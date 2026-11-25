# MoonLight Lab — Code Study Guide

A cheat sheet for explaining **what the code does, why it is written that way, and what else could have been used instead**. Every pattern below is a real, repeated fragment from this project (paths and line numbers included so you can open the file while you study).

---

## 0. The 30-second overview

**It is a quiz / assessment web app.**

```
Browser (React + TypeScript, Vite)
        │  axios + Bearer token in localStorage
        ▼
Laravel 11 API  (/api/v1/...)
        │  Sanctum auth, roles, Policies, validation
        ▼
MySQL/SQLite tables: quizzes → questions → answers
                     classes → assignments → attempts
        │
        ▼
Piston API (external) runs student code when a question type is "code"
```

A request usually travels through this pipeline:

1. `routes/api.php` matches the URL and applies middleware (`auth:sanctum`, `teacher`, `throttle:...`).
2. A **FormRequest** (or `$request->validate()`) rejects bad input with a `422`.
3. A **Policy/Gate** or `abort(403)` checks that this user may do this to this record.
4. A **Controller** calls Eloquent (`create`, `update`, `with`, `load`, `paginate`).
5. An **API Resource** shapes the JSON and hides private fields (correct answers).
6. React receives that JSON through an axios wrapper and renders it.

> **The one idea behind most of this code:** the browser is never trusted. It cannot decide your role, it cannot decide a score, it cannot extend a timer, and it is never sent the correct answer.

---

# PART A — Backend (Laravel)

## A1. Standard CRUD controller skeleton

**Where:** `backend/app/Http/Controllers/Api/V1/Category/CategoryController.php:23-47`; same shape in `QuizController.php:35-51,133-156`, `UserController.php:34-71`, `AssignmentController.php:27-128`, `AssessmentController.php:25-84`.

```php
public function store(StoreCategoryRequest $request)
{
    $category = Category::create($request->validated());
    return response()->json(new CategoryResource($category->load('media')), 201);
}

public function show(Category $category)
{
    return new CategoryResource($category->load('media'));
}

public function update(UpdateCategoryRequest $request, Category $category)
{
    $category->update($request->validated());
    return response()->json(new CategoryResource($category->load('media')));
}

public function destroy(Category $category)
{
    $category->delete();
    return response()->noContent();
}
```

**What it means.** The `{category}` in the URL is automatically turned into a `Category` model object before the method runs (*implicit route model binding*). `$request->validated()` contains only the fields that passed validation. `201` means "created", `204` means "done, no body to send back".

**Why we do it here.** The app has many parallel "families" of records (quiz → questions → answers, class → assignments → attempts). Keeping the same skeleton makes every endpoint predictable and leaves a clear place to add ownership checks (`Gate::authorize`) where needed.

**Other ways.** `Route::apiResource('categories', ...)` generates all five routes at once (used for `users` at `routes/api.php:56`); a base controller / repository trait would remove duplication; single-action ("invokable") controllers are another style. The trade-off: generated or hidden code is less explicit when you need different permission rules per action.

**If asked:** *"Why return 201 for store and 204 for delete?"* — HTTP semantics: 201 confirms a new resource was created, 204 says the action succeeded but there is intentionally no response body.

---

## A2. Custom string IDs — the `HasCustomId` trait

**Where:** `backend/app/Traits/HasCustomId.php:18-52`, used by 18 models; e.g. `backend/app/Models/Question.php:10-18`.

```php
protected static function bootHasCustomId()
{
    static::creating(function ($model) {
        if (empty($model->{$model->getKeyName()})) {
            $model->{$model->getKeyName()} = static::generateUniqueId($model);
        }
    });
}

do {
    $letters = strtoupper(Str::random(5));
    $numbers = rand(10000, 99999);
    $id = "{$prefix}{$letters}{$numbers}";
} while ($model::where($keyName, $id)->exists());

public function getIncrementing() { return false; }
public function getKeyType() { return 'string'; }
```

```php
// app/Models/Question.php
use HasCustomId;
protected $primaryKey = 'question_id';
protected $idPrefix = 'QST';
```

**What it means.** Laravel model *events* let you run code at a point in the lifecycle — `creating` fires just before the INSERT. The trait generates an ID like `QSTAB12X34891` and re-rolls it if that ID already exists. `getIncrementing()` returning `false` tells Eloquent "do not expect the database to hand me an auto-increment integer".

**Why we do it here.** IDs are human-readable and self-describing (`Q` = quiz, `QST` = question, `ANS` = answer, `USR` = user, `CLS` = class, `PTY` = party). That makes URLs, exports and debugging easier, and avoids exposing a guessable sequence like `quiz #42`. The migration must match: `$table->string('quiz_id')->primary();` (`2026_06_09_120901_create_quizzes_table.php:15`).

**Other ways.** `Str::uuid()` / ULIDs (already used for email verification tokens in `app/Models/EmailVerification.php:30-34`), plain database auto-increment integers, or Hashids. A database sequence or UUID removes the "check-then-insert" loop, though UUIDs are longer and less readable.

**If asked:** *"Isn't the do/while check a race condition?"* — Strictly yes, two inserts could theoretically generate the same ID between check and insert. In this app the probability is tiny; a UUID or a database unique constraint + retry would remove it. The migrations do declare the columns as primary keys, so the database is the final guard.

---

## A3. Route model binding, including a custom key

**Where:** `backend/routes/api.php:122-125`, controller at `app/Http/Controllers/Api/V1/Party/PartyController.php:217`.

```php
Route::get('/parties/{party:party_code}/state', [PartyController::class, 'state']);
Route::post('/parties/{party:party_code}/answer', [PartyController::class, 'answer']);

public function state(Request $request, Party $party): JsonResponse
```

**What it means.** The `{party}` placeholder matches the `Party $party` type-hint, so Laravel fetches the row for us. Normally it looks up the primary key; `:party_code` says "look up the `party_code` column instead". If nothing is found, Laravel returns `404` automatically.

**Why we do it here.** A party is joined by a short, shareable 6-character code, while the row's real primary key is `PTY...`. Players type the short code; the controller still gets a full model object. The same idea applies implicitly everywhere else: `Media` resolves by `file_id`, `Quiz` by `quiz_id`, `Question` by `question_id` because those models declare custom primary keys.

**Other ways.** `getRouteKeyName()` on the `Party` model, `Route::bind('party', ...)`, a custom `resolveRouteBinding()`, or a manual lookup (`Classes::where('code', ...)->first()` in `StudentClassController.php:198`).

**If asked:** *"What happens if the code doesn't exist?"* — Implicit binding throws a `ModelNotFoundException`, which Laravel converts into a 404 JSON response, so the controller never has to check.

---

## A4. Validation — FormRequests and inline rules

**Where:** `backend/app/Http/Requests/StoreQuizRequest.php:9-27`; inline version `QuizAttemptController.php:193-204`; pre-normalising input `ImportQuizRequest.php:43-48`.

```php
public function authorize(): bool { return true; }

public function rules(): array
{
    return [
        'title' => ['required', 'string', 'max:255'],
        'category_id' => ['nullable', 'string', 'exists:categories,category_id'],
        'difficulty' => ['nullable', 'string', 'in:easy,medium,hard'],
        'status' => ['sometimes', 'string', 'in:draft,published,archived'],
    ];
}
```

```php
$data = $request->validate([
    'answers.*.question_id' => ['required', 'string'],
    'answers.*.answer_ids.*' => ['string'],
    'answers.*.code' => ['nullable', 'string', 'max:10000'],
]);
```

**What it means.** A FormRequest is a special request class: Laravel runs `authorize()` and `rules()` **before** the controller method. If validation fails, Laravel responds with `422` and field errors — the controller body never runs. `exists:categories,category_id` checks that the given ID really exists in another table. `answers.*.x` is wildcard syntax for "validate `x` on every item of the answers array".

**Why we do it here.** It is an API, so the client must get machine-readable errors. Quizzes, imports and attempts have deeply nested JSON (questions → answers → code tests), which wildcard rules handle neatly. Validation is also a security boundary: without `exists:`, a student could attach an answer to a question that is not theirs.

**Other ways.** Keep everything inline with `$request->validate(...)` (already done in attempt controllers), custom `Rule` objects, `Rule::in(...)`, `Rule::unique()->ignore()` (used in `UpdateUserRequest.php:31`), DTOs, or `Validator::make()` inside a service. FormRequests cost extra files but keep controllers short and make rules reusable.

**If asked:** *"Why does `authorize()` just return true?"* — Because the route middleware already checks login/role, and the controller calls `Gate::authorize()` for per-record ownership. Two FormRequests (`StoreUserRequest`, `UpdateUserRequest`) put their Gate check inside `authorize()` instead. Both are valid placements.

---

## A5. Authorization in four layers

**Where:** `routes/api.php:44,134,140`; `bootstrap/app.php:15-20`; `app/Http/Middleware/TeacherMiddleware.php:12-25`; `app/Policies/QuizPolicy.php:17-39`; `QuizController.php:56,82,135,151`.

```php
Route::middleware(['auth:sanctum', 'teacher'])->group(function () { ... });

$middleware->alias([
    'admin' => \App\Http\Middleware\AdminMiddleware::class,
    'teacher' => \App\Http\Middleware\TeacherMiddleware::class,
    'optional.sanctum' => \App\Http\Middleware\OptionalSanctum::class,
    'verified.email' => \App\Http\Middleware\EnsureEmailIsVerified::class,
]);
```

```php
if (!in_array($user?->role?->title, [Role::ADMIN, Role::TEACHER])) {
    abort(403, 'Unauthorized.');
}
```

```php
Gate::authorize('view', $quiz);   // QuizController.php:56
```

```php
public function view(?User $user, Quiz $quiz): Response
{
    if ($quiz->is_public) return Response::allow();
    if ($user && $quiz->author_id === $user->id) return Response::allow();
    // ...or the student has an active assignment to that quiz
    return Response::deny('You do not have permission to view this quiz.');
}
```

**What it means.** Four different questions are answered at four different places:

| Layer | Question | Mechanism |
|---|---|---|
| 1. Authentication | Who are you? | `auth:sanctum` |
| 2. Role | Are you a teacher/admin? | `teacher`, `admin` middleware |
| 3. Verification | Have you verified your email before creating content? | `verified.email` |
| 4. Ownership | Does *this* user own / may they see *this* quiz? | `Gate::authorize()` + Policy, or inline `abort(403)` |

`?User $user` (nullable) is deliberate: public profile/quiz pages allow guests, and `optional.sanctum` logs a user in only if a token happens to be present.

**Why we do it here.** Global roles are not enough. A student may read a *private* quiz if their teacher assigned it to their class (`QuizPolicy.php:27-35`), and a teacher may only edit classes they created (`ClassController.php:68` repeats `if ($class->teacher_id !== $request->user()->id) abort(403);`). Those rules depend on the specific record, so they belong in policies or inline checks.

**Other ways.** `authorizeResource()` in controllers, `can:` middleware on routes, policy auto-discovery instead of explicit registration (`AppServiceProvider.php:33-34`), or Spatie's roles/permissions package (not installed — roles are hand-written via `app/Models/Role.php` constants).

**If asked:** *"Why middleware AND policies?"* — Middleware rejects whole groups of requests cheaply (role-level); policies decide per-model access and can inspect relationships. They are complementary.

---

## A6. API Resources — hiding fields with `when` / `whenLoaded`

**Where:** `app/Http/Resources/QuizResource.php:29-46`, `QuestionResource.php:10-33`, `AnswerResource.php:22-31`, `UserResource.php:41-59`.

```php
$isAuthor = $request->user()?->id === $this->author_id;

return [
    'config' => $this->when($isAuthor, $this->config),
    'questions_count' => $this->whenCounted('questions'),
    'category' => $this->whenLoaded('category', fn () => new CategoryResource($this->category)),
    'questions' => $this->whenLoaded('questions', fn () => $this->questions->map(
        fn ($question) => (new QuestionResource($question))->setAuthor($isAuthor)
    )),
];
```

**What it means.** A Resource is a transformation layer between your Eloquent model and the JSON response. `whenLoaded('category')` only includes the `category` key if that relationship was actually eager-loaded, so the same resource works for list and detail endpoints without extra queries. `when($isAuthor, ...)` drops the key entirely for other users — not even the field name is sent.

**Why we do it here.** This is the security boundary for answers. `AnswerResource` hides `is_correct`, `QuestionResource` hides `correct_text` / `match_mode` / `is_private`, and code tests are hidden too. If the browser had the correct answers, it could calculate (or fake) its own score. The `setAuthor()` method passes request context into nested question resources.

**Other ways.** Call `Gate::check()` inside the resource, build plain arrays with `->only()`, or create separate `StudentQuestionResource` and `TeacherQuestionResource` classes. Fractal transformers are the classic non-Laravel option.

**If asked:** *"Why not just send everything and hide it in React?"* — Anything sent to the browser can be read in DevTools. Sensitive data must be omitted on the server.

---

## A7. Eloquent relationships with custom keys + eager loading

**Where:** `app/Models/Quiz.php:39-56`, `Question.php:62-80`, `QuizController.php:20-32,58-61`, `StudentClassController.php:41-42`.

```php
return QuizResource::collection(Quiz::with(['category', 'media', 'author.avatar'])
    ->withCount('questions')
    ->where('is_public', true)
    ->latest()
    ->paginate($this->perPage($request)));
```

```php
$quiz->load(['questions' => function ($q) use ($request) {
    $q->visibleTo($request->user())->with('answers')->orderBy('display_order');
}]);
```

```php
public function answers()
{
    return $this->hasMany(Answer::class, 'question_id', 'question_id');
}
```

**What it means.** `with()` is eager loading: instead of one query per row (the *N+1 problem*), Laravel loads all related rows in a few extra queries. `load()` does the same thing for a model you already have. `withCount()` adds a `questions_count` column via a subquery. `author.avatar` loads nested relations with dot notation. Note the explicit foreign/local key arguments in `hasMany`/`belongsTo` — because primary keys are custom strings (`quiz_id`, `file_id`), Eloquent cannot guess them.

**Why we do it here.** Almost every endpoint returns nested JSON: quiz → category → media → author → avatar, class → students → attempts. The constrained closure filters what a particular user is allowed to see *inside* the eager load, which pairs with the Resources in A6.

**Other ways.** `loadMissing()`, manual joins with explicit selects, query/repository classes that centralise the common relation lists, or `->toQuery()` for more control. The trade-off is verbosity versus predictability and query count.

**If asked:** *"What is the N+1 problem?"* — If you fetch 20 quizzes and then access `$quiz->category` for each, you run 21 queries. `with('category')` turns that into 2.

---

## A8. Conditional query building — `when()` and local scopes

**Where:** `QuizController.php:24-31`, `app/Models/Question.php:82-88`, `app/Models/Notification.php:30-33`.

```php
->when($request->filled('author'), function ($query) use ($request) {
    $query->whereHas('author', fn($q) => $q->where('username', $request->input('author')));
})
->when($request->filled('category'), fn($query) => $query->where('category_id', $request->input('category')))
->when($request->filled('search'), fn($query) => $query->where(fn($w) => $w
    ->where('title', 'like', '%'.$request->input('search').'%')
    ->orWhere('description', 'like', '%'.$request->input('search').'%')))
```

```php
public function scopeVisibleTo($query, ?User $user)
{
    return $query->where(function ($q) use ($user) {
        $q->where('is_private', false)
          ->orWhere(fn($q2) => $user && $q2->whereHas('quiz', fn($q3) => $q3->where('author_id', $user->id)));
    });
}
```

**What it means.** `when($condition, $callback)` adds a WHERE clause only when the condition is true — it replaces an `if` around a query builder chain. A *local scope* is a reusable query method named `scopeXxx()` and called as `->visibleTo($user)`. Nested closures create grouped `(A OR B)` parentheses so filters do not accidentally leak across each other.

**Why we do it here.** The browse page has optional filters (author, category, search) passed as query string parameters. The visibility rule for questions is needed both when showing a quiz and when grading an attempt, so putting it in a scope prevents the two places drifting apart.

**Other ways.** Plain `if` statements, a pipeline of filter objects, a dedicated Query class, or a global `Scope` implementing `Illuminate\Database\Eloquent\Scope`.

**If asked:** *"Why wrap the search in a nested `where`?"* — Without it, `WHERE is_public = 1 AND title LIKE ... OR description LIKE ...` would let a private quiz through because `OR` binds more loosely than `AND`. The closure adds parentheses.

---

## A9. Hand-shaped JSON responses and explicit type casts

**Where:** 170 occurrences in 24 files; e.g. `QuizAttemptController.php:36-53,317-329`, `QuizStatsController.php:91-113`.

```php
return response()->json($attempts);   // after ->map(...)
```

```php
return response()->json([
    'attempt_id' => $attempt->id,
    'score' => $score,
    'total' => $total,
    'percentage' => $total > 0 ? (int) round($score / $total * 100) : 0,
    'questions' => $review,
], 201);
```

```php
'score' => (float) $attempt->score,
'final_score' => $attempt->finalScore(),
```

**What it means.** We build the exact response array ourselves. The `(float)` / `(int)` / `(bool)` casts matter because MySQL `DECIMAL` columns come back as strings in PHP; casting keeps the JSON contract stable for TypeScript on the frontend. `->map(...)` is a Laravel Collection method that transforms each item.

**Why we do it here.** The SPA needs predictable field names (`final_score`, `attempt_number`, `questions`) across many different endpoints. Where a Resource already exists we return one; where the payload is a one-off report (stats, review screens) we shape it inline.

**Other ways.** API Resources everywhere, dedicated response DTO classes, or Laravel's `JsonResource` wrapping (`UserResource::withoutWrapping()` at `AppServiceProvider.php:31` disables the default `data` wrapper for users).

**If asked:** *"Why cast a decimal to float?"* — Eloquent returns `1.50` as the string `"1.50"`; JSON would then contain a string and `number` types in TypeScript would break.

---

## A10. Server-side grading — the loop, `match()`, and hidden tests

**Where:** `app/Http/Controllers/Api/V1/Student/QuizAttemptController.php:254-286,458-494`; assessment version `AssessmentAttemptController.php:169-200`; `app/Services/CodeRunner.php:59-91`.

```php
foreach ($questions as $question) {
    $scorable = $question->question_type !== 'theory';
    $correct = $scorable ? $this->isCorrect($question, $given) : null;

    if ($question->question_type === 'code') {
        $outcome = $this->runner->runTests($code, $question->language, $question->tests);
        $correct = $outcome['total'] > 0 && $outcome['passed'] === $outcome['total'];
    }

    if ($scorable) { $total++; if ($correct) { $score++; } }
}
```

```php
return match ($question->question_type) {
    'single_choice', 'multiple_choice', 'true_false' => $this->choiceMatches($question, $given),
    'text_input' => $this->textMatches($question, (string) ($given['text'] ?? '')),
    default => false,
};
```

```php
->reject(fn ($result) => $result['hidden'])   // don't reveal hidden test cases
```

**What it means.** `match()` is PHP 8's switch expression: it picks one arm and returns its value (strict comparison, no fall-through). `CodeRunner::runTests()` sends each test case to the external Piston API with the test's input on stdin and compares trimmed stdout with the expected output. Theory questions are excluded from automatic scoring and are graded by the teacher later.

**Why we do it here.** Correct answers are deliberately never sent to the browser (see A6), so only the server can grade. Hidden test cases must be stripped from the response before it reaches the student, otherwise they could hard-code the answers. Assessments repeat the same logic but award proportional points per question.

**Other ways.** Extract a `GradingService` with one strategy class per question type (shared by quizzes and assessments), use Laravel queued jobs for code execution so the HTTP request does not wait, or store expected answers in a separate table instead of a JSON `config` column.

**If asked:** *"Why is grading in the controller, not in JavaScript?"* — Client-side grading would let the student edit the score, and the browser would need the answer key.

---

## A11. Signed timers (HMAC) and the grace period

**Where:** `QuizAttemptController.php:23,103-142,404-440`; identical idea in `AssessmentAttemptController.php:17`.

```php
private const TIME_LIMIT_GRACE_SECONDS = 15;

$signature = hash_hmac('sha256', $payload, (string) config('app.key'), true);
return $payload.'.'.$this->base64UrlEncode($signature);
```

```php
if (! hash_equals($expected, $this->base64UrlDecode($signature) ?? '')) return null;
```

**What it means.** The server returns `started_at`, `deadline_at` and an `attempt_token`. The token is `payload.signature`, where the signature is an **HMAC** — a keyed hash using the app's secret key. The browser can carry the token around but cannot forge a different start time: changing the payload changes the signature. `hash_equals()` is a *constant-time* comparison, which avoids leaking timing information to an attacker.

**Why we do it here.** A timed quiz cannot trust the browser clock or the browser's own start time. The 15-second grace absorbs network latency so a submission sent exactly at the deadline is not lost.

**Other ways.** Laravel's signed URLs / `URL::temporarySignedRoute()`, `Crypt::encryptString()`, JWT, or simply storing `started_at` in the attempts table and checking it on submit (less stateless, but simpler).

**If asked:** *"Why not just use `now()` when grading?"* — That would give unlimited time; the signed start timestamp is what makes the time limit enforceable.

---

## A12. Database transactions, row locks and unique violations

**Where:** `AiQuizController.php:24-25,95-109`; `PartyController.php:117-154,284-309`; `EmailChangeController.php:143-150`.

```php
try {
    $result = DB::transaction(function () use ($request) {
        // quiz + all questions + all answers
        return $quiz->load(['category', 'media', 'author', 'questions.answers']);
    });
```

```php
$locked = Party::whereKey($party->id)->lockForUpdate()->first();
```

```php
catch (QueryException $e) {
    if ($this->isUniqueViolation($e)) { return [null, ['Nickname already taken', 422]]; }
    throw $e;
}
```

**What it means.** `DB::transaction()` wraps writes in one unit: everything commits together or nothing does. `lockForUpdate()` takes a pessimistic database lock on that row so two concurrent joins cannot both succeed. The unique index (in the migration) is the final backstop, and SQLSTATE `23000` is caught to turn a duplicate into a friendly message.

**Why we do it here.** A quiz import writes one quiz plus N questions plus N answers — a half-imported quiz would be useless. Party joins and answers are race-prone (two players, same nickname/double submit). An email change must never update the user but leave the verification row behind.

**Other ways.** Optimistic locking with a `version` column, idempotency keys plus queued jobs, advisory locks, or relying purely on unique constraints and retrying failed inserts.

**If asked:** *"What does rollback mean?"* — If any statement inside the closure throws, the database discards all statements from that transaction, leaving the previous state intact.

---

## A13. Throttling and cache counters

**Where:** `routes/api.php:36-41,48,51-53,93,111-112,117,121-123`; `AuthController.php:91-134`; `QuizStatsController.php:120-124`.

```php
Route::post('/register', ...)->middleware('throttle:10,1');      // 10 per minute
Route::post('/forgot-password', ...)->middleware('throttle:5,10,email'); // 5 per 10 min per email
Route::post('/run-code', ...)->middleware('throttle:20,1');     // expensive external call
```

```php
$throttleKey = 'login:'.Str::lower((string) $request->input('login')).'|'.$request->ip();
$this->ensureIsNotRateLimited($throttleKey, 5);
abort(429, "Too many login attempts...", ['Retry-After' => $seconds]);
```

```php
Cache::add($key, 1, now()->addHour());  // count one view per IP per hour
```

**What it means.** `throttle:10,1` = 10 requests per 1 minute, tracked per IP (or per email when a third argument is given). Login uses a hand-written limiter with two keys — account and IP — because a school shares one public IP. `429 Too Many Requests` plus a `Retry-After` header tells the client when to try again.

**Why we do it here.** Registration, password reset, code execution (external API, expensive), and party joins are abuse-prone. `Cache::add` only succeeds if the key is absent, which makes "one view per IP per hour" trivial.

**Other ways.** Named limiters via `RateLimiter::for()` (one is defined in `AppServiceProvider.php:36-38` but not applied), Redis-backed distributed limiters, reverse-proxy/WAF limits, or Sanctum token abilities.

---

## A14. Import / export without extra packages

**Where:** `ImportQuizRequest.php:28-48`, `AiQuizController.php:41-109`, `QuizController.php:75-130`, `AssignmentController.php:210-261`, `AssessmentController.php:155-205`.

```php
if (in_array($type, $choiceTypes) && count($qData['answers'] ?? []) < 2) {
    throw ValidationException::withMessages([...]);
}
```

```php
return response()->json([
    'format' => 'moonlight-quiz',
    'version' => 1,
    'title' => $quiz->title,
    'questions' => $questions,
]);
```

```php
$callback = function () use ($students, $attempts) {
    $out = fopen('php://output', 'w');
    fwrite($out, "\xEF\xBB\xBF");   // UTF-8 BOM so Excel reads accents correctly
    fputcsv($out, ['Student', 'Email', 'Attempt', ...]);
};
return response()->streamDownload($callback, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
```

**What it means.** The export writes JSON with an explicit `format` + `version` so the file can be imported back later. The CSV export uses a **streamed response**: rows are written to `php://output` as the download proceeds instead of building a giant string in memory. The BOM (`EF BB BF`) is a marker that makes Excel detect UTF-8.

**Why we do it here.** Teachers back up / move quizzes between installations and download gradebooks. Only `laravel/framework` and Sanctum are installed (`composer.json:7-12`), so CSV is written with PHP's built-in `fputcsv` rather than an Excel package.

**Other ways.** `maatwebsite/excel`, queued exports saved with `Storage::put()` and downloaded via signed URLs, or a shared `CsvExporter` service — the two CSV methods are nearly identical and are the most obvious duplication in the codebase.

---

## A15. Media upload and cleanup

**Where:** `app/Http/Controllers/Api/V1/Media/MediaController.php:26-58,86-90`; `app/Models/User.php:58-65`.

```php
$fileId = 'MEDIA-' . strtoupper(Str::random(5)) . '-' . rand(10000, 99999);
$folder = match (true) {
    str_starts_with($mime, 'image/') => 'images',
    str_starts_with($mime, 'video/') => 'videos',
    default => 'documents',
};
$path = $file->storeAs("$folder/" . auth()->id(), "$fileId.$ext", 'public');
```

```php
Storage::disk('public')->delete($media->file_path);
$media->delete();
```

**What it means.** `storeAs()` validates, moves the uploaded file to `storage/app/public/<folder>/<user id>/<name>`, and returns its path. `match (true)` works like a switch on boolean conditions — the first true condition wins. Deleting the DB row also deletes the physical file.

**Why we do it here.** Media is reused for quiz covers, question images/audio and user avatars. Grouping by MIME type and user ID keeps storage organised and makes avatar replacement predictable.

**Other ways.** Laravel's built-in file uploads with automatic hashing (`$request->file('x')->store()`), model observers/events for cleanup, object storage (S3), or storing images as base64 in the database (not recommended for size).

---

## A16. Notifications, mail and hashed tokens

**Where:** `AssignmentController.php:70-78`, `ClassController.php:157-163`, `app/Models/EmailVerification.php:42-59`, `app/Http/Controllers/Api/V1/User/EmailChangeController.php:184`.

```php
Notification::create([
    'user_id' => $student->id,
    'type' => 'assignment_new',
    'title' => 'New assignment',
    'body' => "New assignment \"{$assignment->title}\" in class \"{$class->name}\".",
    'data' => ['assignment_id' => $assignment->id, 'class_id' => $class->id],
]);
```

```php
if (! $expected || ! hash_equals($expected, hash('sha256', $token))) { ... }
```

**What it means.** In-app notifications are just database rows with a JSON `data` column (see `app/Models/Notification.php`). Email goes through Mailable classes (`app/Mail/VerificationCodeMail.php`, `EmailChangeMail.php`). The raw token is never stored: only its SHA-256 hash is, and comparison uses constant-time `hash_equals`.

**Why we do it here.** Students need to see "new assignment" in the bell icon; email verification gates content creation. Hashing tokens means a database leak does not immediately hand over usable verification links.

**Other ways.** Laravel's built-in database notification channel (`$user->notify()`) instead of a custom table, queued mail (`ShouldQueue`) so registration does not wait for SMTP, signed URLs instead of raw tokens, and events/listeners to replace the repeated `Notification::create` blocks.

---

## A17. Soft deletes

**Where:** `app/Models/Quiz.php:10`, `User.php:18`, `Classes.php:11`, `Comment.php:11`; migration line 43 of the quizzes migration.

```php
use HasCustomId, SoftDeletes;
...
$table->softDeletes();
```

```php
while (static::withTrashed()->where('username', $username)->exists()) {
    $username = $base.'_'.$suffix++;
}
```

**What it means.** `delete()` sets `deleted_at` instead of removing the row; Eloquent automatically adds `WHERE deleted_at IS NULL` to every query. `withTrashed()` deliberately includes hidden rows.

**Why we do it here.** Deleted quizzes and classes must not break historical attempts and grades. The `User` model also needs `withTrashed()` when picking a new username, because soft-deleted users keep their place in the unique index.

**Other ways.** An `is_archived` boolean/status column, hard deletes with a separate audit table, or explicit `trashed()`-aware scopes. `Notification` intentionally does *not* use soft deletes.

---

## A18. Migrations and foreign keys with custom primary keys

**Where:** `backend/database/migrations/2026_06_09_120901_create_quizzes_table.php:12-43`; `2026_07_25_000004_create_quiz_attempts_table.php:26`.

```php
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('quizzes', function (Blueprint $table) {
            $table->string('quiz_id')->primary();
            $table->string('author_id');
            $table->foreign('author_id')->references('id')->on('users')->onDelete('cascade');
            $table->foreignId('quiz_status_id')->constrained('quiz_statuses', 'quiz_status_id')->onDelete('restrict');
            $table->softDeletes();
        });
    }
    public function down(): void { Schema::dropIfExists('quizzes'); }
};
```

**What it means.** Anonymous migration classes have `up()` (apply) and `down()` (reverse). Because IDs are generated in PHP, the key is a `string`, so we need the explicit `foreign(...)->references(...)` form; `foreignId()->constrained()` is a shortcut for integer keys. `onDelete('cascade' | 'restrict' | 'set null')` defines what happens to child rows when a parent disappears. The unique index on `(assignment_id, student_id, attempt_number)` enforces "no duplicate attempt numbers".

**Why we do it here.** The database enforces referential integrity even if application code has a bug. `cascade` for a user's quizzes, `restrict` for quiz statuses, `set null` for optional category/media.

**Other ways.** `foreignId()->constrained()` where integer keys are used, schema macros for repeated column sets, or a single consolidated schema file (less history, harder to review changes).

---

## A19. The small idioms you will see everywhere

**(a) Unique-code loops** — `PartyController.php:495-502`, `ClassController.php:221-227`:

```php
do { $code = strtoupper(Str::random(6)); } while (Party::where('party_code', $code)->exists());
```

Same idea as the custom IDs: generate, check, retry.

**(b) `match()` instead of `switch`** — `MediaController.php:39-45`, `QuizAttemptController.php:460-464`, `EmailChangeMail.php:26-29`:

```php
$step => $subject,   // PHP 8 strict comparison, returns a value, no fall-through
```

**(c) Collection shaping** — `QuizController.php:99-103`, `StudentClassController.php:114`:

```php
->map(fn (...) => [...])->values()->all();
```

`map()` transforms, `values()` re-indexes the array after filtering, `all()` converts the Collection to a plain PHP array for JSON.

**(d) Fresh state after a write** — `AssignmentController.php:295`, `AssessmentController.php:74`:

```php
$model->fresh();   // re-query from the database after triggers/updates
```

**(e) JSON columns as pseudo-fields** — `Question.php:30-60`:

```php
protected $casts = ['config' => 'array'];
public function getCorrectTextAttribute(): ?string { return $this->config['correct_text'] ?? null; }
```

An accessor (`getXxxAttribute`) lets you write `$question->correct_text` even though the value lives inside the JSON `config` column. The same accessors are duplicated in `AssessmentQuestion.php:44-70`.

**Alternatives:** PHP enums for the `match` keys, a shared `CodeGenerator` / `JsonConfigAccessor` trait for the duplicated bits, and DTOs instead of arrays.

---

# PART B — Frontend (React + TypeScript)

## B1. One configured axios client, token storage, and interceptors

**Where:** `frontend/src/api/client.ts:4-58`.

```ts
export const apiClient: AxiosInstance = axios.create({
  baseURL: apiUrl(),
  headers: { Accept: "application/json", "Content-Type": "application/json" },
});

const TOKEN_KEY = "token";
export const tokenStore = {
  get: (): string | null => localStorage.getItem(TOKEN_KEY),
  set: (token: string): void => localStorage.setItem(TOKEN_KEY, token),
  clear: (): void => localStorage.removeItem(TOKEN_KEY),
};

apiClient.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 401) tokenStore.clear();
    return Promise.reject(error);
  }
);
```

**What it means.** An *interceptor* is a hook axios runs on every request/response. The request interceptor attaches the saved `Bearer` token automatically, so no page has to remember to do it. The response interceptor watches for `401 Unauthorized` and deletes the stale token. `getErrorMessage()` below it converts Laravel's field errors into one readable string.

**Why we do it here.** There are ~12 API modules and dozens of components. Centralising the token and base URL means the rule is written once. Since Laravel Sanctum issues a token that the browser keeps in `localStorage`, a hard refresh still stays logged in.

**Other ways.** Cookies + Sanctum's `auth:sanctum` cookie mode (no token in JS, more secure against XSS), a React Query client with a global `fetch` wrapper, or a small custom `fetch()` helper. `localStorage` is convenient but readable by any script on the page — cookies with `HttpOnly` avoid that.

**If asked:** *"Why clear the token on 401?"* — A 401 means the token is invalid/expired, so keeping it would cause every following request to fail too. The UI then falls back to the signed-out state.

---

## B2. Environment-driven URLs

**Where:** `frontend/src/config/index.ts:1-14`.

```ts
export const config = {
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "/api",
  apiVersion: "v1",
  storageBaseUrl: (import.meta.env.VITE_STORAGE_BASE_URL as string | undefined) ?? "/storage",
};

export const apiUrl = (path = ""): string => {
  const base = `${config.apiBaseUrl}/${config.apiVersion}`.replace(/\/+$/, "");
  return `${base}/${path}`.replace(/([^:])\/+/g, "$1/");
};
```

**What it means.** Vite injects `import.meta.env.VITE_*` variables at build time. The `??` (nullish coalescing) supplies a default when the variable is not set. The regexes trim duplicate slashes without breaking `https://`.

**Why we do it here.** The same frontend runs in Docker, in local `npm run dev`, and possibly behind a different domain. Only the `.env` file changes — no code edits and no rebuild-specific URLs hard-coded in components.

**Other ways.** A single `.env` with `VITE_API_URL` including the version, a runtime config fetched from `/config.json`, or a reverse proxy that always maps `/api` to the backend.

---

## B3. AuthProvider + custom `useAuth` hook

**Where:** `frontend/src/context/AuthContext.tsx:15-100`, mounted in `App.tsx:8`.

```tsx
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(tokenStore.get()));

  useEffect(() => {
    if (!tokenStore.get()) return;
    let active = true;
    (async () => {
      try {
        const nextUser = await fetchCurrentUser();
        if (active) setUser(nextUser);
      } catch {
        if (active) { tokenStore.clear(); setUser(null); }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const refresh = useCallback(async () => { /* refetch /me */ }, []);
  const login = useCallback(async (payload) => {
    const { data } = await authApi.login(payload);
    const token = data.access_token ?? data.token ?? data.data?.token;
    if (!token) throw new Error("Login response did not contain a token.");
    tokenStore.set(token);
    await refresh();
    return data;
  }, [refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
```

**What it means.** Context is React's built-in way to pass data to distant components without threading props through every level. The provider owns the shared state (`user`, `loading`) and the actions (`login`, `register`, `logout`, `refresh`). The `useAuth()` wrapper hides `useContext` and throws a helpful error if a component is used outside the provider. `useCallback` keeps function identities stable so effects that depend on them do not re-run on every render.

**Why we do it here.** The header, every page, notifications and role checks all need the current user. Loading it once on mount (from `/api/v1/user`) avoids a request per component.

**Other ways.** Zustand / Redux / Jotai for global state, React Query for server state, or passing props manually (impractical at this depth). Context is built in and sufficient here.

**If asked:** *"What is the `active` flag for?"* — React can unmount a component while a request is still in flight. Calling `setState` afterwards warns or updates a dead component; `active = false` in the cleanup prevents that.

---

## B4. The repeated "load data on mount / when params change" effect

**Where:** `pages/quiz/MyQuizzesPage.tsx:51-76`, `pages/party/PartyRoomPage.tsx:147-173`, and most list/detail pages.

```tsx
useEffect(() => {
  if (!user) return;
  let active = true;

  (async () => {
    setQuizzesLoading(true);
    setError(null);
    try {
      const { data } = await quizApi.myQuizzes(page);
      if (!active) return;
      setQuizzes(data.data);
      setMeta({ currentPage: data.meta.current_page, lastPage: data.meta.last_page, total: data.meta.total });
    } catch (err) {
      if (!active) return;
      setError(getErrorMessage(err, "Could not load your quizzes right now."));
    } finally {
      if (active) setQuizzesLoading(false);
    }
  })();

  return () => { active = false; };
}, [user, page]);
```

**What it means.** `useEffect` runs side effects after render. The dependency array `[user, page]` means "re-run when `user` or `page` changes". The IIFE `(async () => { ... })()` is needed because `useEffect` itself cannot be `async`. `try / catch / finally` sets loading state on every path.

**Why we do it here.** This app uses plain React state for server data — there is no React Query/SWR dependency (`frontend/package.json:12-20`). The pattern is repeated because every list page needs loading, error and pagination handling.

**Other ways.** A reusable `useAsync`/`useFetch` hook (would remove the duplication), TanStack Query (caching, retries, refetch-on-focus for free), or loading data in a router loader. If you get asked "what would you improve?", this duplication is the best answer.

---

## B5. Polling and timers with cleanup

**Where:** `pages/party/PartyRoomPage.tsx:147-180`, `pages/quiz/QuizPlayPage.tsx:211`, `pages/assessment/AssessmentTakePage.tsx:68`.

```tsx
void tick();
const timer = window.setInterval(() => void tick(), POLL_INTERVAL_MS);

return () => {
  active = false;
  window.clearInterval(timer);
};
```

```tsx
const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
return () => window.clearInterval(timer);
```

**What it means.** `setInterval` repeats a function on a schedule. Party rooms poll `/state` to see other players' answers and the current question; quiz pages tick a clock every second to update the remaining time. The cleanup function clears the interval so it does not keep running after navigation. `void tick()` means "call it and explicitly ignore the returned Promise" (satisfies lint rules about floating promises).

**Why we do it here.** There is no WebSocket/SSE server in this project. Polling (every 2500 ms in `PartyRoomPage.tsx:20`) is the simplest way to simulate a live multiplayer room, and a 1-second tick makes the countdown feel live while the *authoritative* deadline still comes from the signed server token (A11). The quiz page even corrects for clock skew:

```tsx
// Count down against the server deadline, not the length of time this tab has been open.
const left = Math.max(0, Math.ceil((deadlineAt - (Date.now() + serverOffsetMs)) / 1000));
if (left === 0 && !autoSubmitted.current) {
  autoSubmitted.current = true;   // useRef guard: submit exactly once
  submitRef.current(true);
}
```

**Other ways.** WebSockets / Socket.IO, Server-Sent Events, or a single `setTimeout` that reschedules itself after each response (avoids overlapping requests if the network is slow).

---

## B6. Role-aware UI is a convenience, not security

**Where:** `layouts/AppLayout.tsx:102-128,176`, `pages/quiz/MyQuizzesPage.tsx:108-125`.

```tsx
{(user?.role?.title === "teacher" || user?.role?.title === "admin") && (
  <>
    <NavLink to="/teacher/assessments" className={navLinkClass}>Assessments</NavLink>
    <NavLink to="/teacher/classes" className={navLinkClass}>Classes</NavLink>
  </>
)}
```

```tsx
if (!user) {
  return (/* "You need to be signed in..." + Sign in link */);
}
```

**What it means.** The UI hides links the user should not use and shows a sign-in prompt on protected pages. React Router has no `<ProtectedRoute>` wrapper here — the checks live inside components.

**Why we do it here.** It gives a clean experience (students never see teacher menus). But hiding a link is *not* access control: anyone can type the URL. That is why every protected API route repeats the check on the server (`auth:sanctum`, `teacher`, `admin`, policies — see A5).

**Other ways.** A `<RequireAuth roles={[...]}>` route wrapper, `can:` middleware equivalents on the client, or a central permission helper (`if (user.can('edit', quiz))`). The server check must remain regardless.

**If asked:** *"Is hiding the button enough?"* — No. It only improves UX. Security must be enforced by the API because the browser is under the user's control.

---

## B7. Lazy-loaded pages and Suspense

**Where:** `frontend/src/router/lazyPages.ts:1-50`, `App.tsx:6-20`, `layouts/AppLayout.tsx:205-217`.

```ts
// Every page is loaded on demand, so the first visit only downloads the shell
// plus the page the visitor actually opened.
export const HomePage = lazy(() =>
  import("@/pages/HomePage").then((module) => ({ default: module.HomePage }))
);
export const MyQuizzesPage = lazy(() =>
  import("@/pages/quiz/MyQuizzesPage").then((module) => ({ default: module.MyQuizzesPage }))
);
```

```tsx
<AuthProvider>
  <BrowserRouter>
    <Routes>
      <Route element={<AppLayout />}>
        {routes.map(({ path, element }) => (
          <Route key={path} path={path} element={element} />
        ))}
      </Route>
    </Routes>
  </BrowserRouter>
</AuthProvider>
```

```tsx
<Suspense fallback={<div role="status" className="...animate-spin..." />}>
  <Outlet />
</Suspense>
```

**What it means.** `React.lazy()` splits each page into a separate JavaScript chunk that is downloaded only when that route is visited. `Suspense` shows a spinner while the chunk loads. `routes.tsx` is just a data array mapped into `<Route>` elements, so adding a page is one line.

**Why we do it here.** Monaco editor, Flowbite and many pages are heavy; loading everything at once would make the first paint slow. The app uses Vite + React Router v7 (`package.json:20`).

**Other ways.** Route-based code splitting configured in the router itself (React Router lazy routes), Next.js file-based routing, or no splitting (simpler but larger initial bundle).

---

## B8. API modules as a thin typed layer

**Where:** `frontend/src/api/quiz.ts:14-100`, `api/index.ts:1-10`, `api/types.ts`.

```ts
export interface QuizPayload {
  title: string;
  description?: string | null;
  category_id?: number | string | null;
  time_limit?: number | null;
  play_mode?: QuizPlayMode;
  status?: string;
  is_public?: boolean;
}

export interface SubmitAttemptAnswersPayload {
  assignment_id?: string | null;
  started_at?: string | null;
  attempt_token?: string | null;
  answers: AttemptAnswerPayload[];
}
```

**What it means.** Each domain (quiz, assessment, class, party, media…) has one file exporting small typed functions that call `apiClient`. `api/index.ts` re-exports them so components can `import { quizApi } from "@/api"`. TypeScript interfaces describe the exact request/response shape — the editor flags a typo or missing field before you run the app.

**Why we do it here.** It keeps components free of URL strings and gives one place to update when the API changes. Types mirror the Laravel FormRequests and API Resources, so the two ends of the app stay in sync.

**Other ways.** Generate types from Laravel (e.g. `laravel-typescript`), use Zod schemas to validate responses at runtime, or call axios directly in components (faster to write, much harder to maintain).

---

## B9. Reusable presentational components + shared class strings

**Where:** `components/QuizCard.tsx`, `components/Pagination.tsx`, `components/VerifyEmailNotice.tsx`, `pages/quiz/MyQuizzesPage.tsx:12-38`.

```tsx
function StatusBadge({ status }: { status?: string | null }) {
  const label = status?.trim() ? status.trim() : "Draft";
  const published = label.toLowerCase() === "published";
  return <Badge color={published ? "success" : "gray"} size="sm">{published ? "Published" : "Draft"}</Badge>;
}

const newQuizButtonClasses =
  "inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white ...";
```

**What it means.** Small components take props and return UI; styling constants are stored in variables and reused on several elements. `?.` (optional chaining) avoids crashing when `status` is null. Tailwind classes like `dark:bg-sky-400` apply only in dark mode.

**Why we do it here.** The same cards, badges, buttons, alerts and pagination appear on many pages. Extracting them keeps markup consistent and makes theme changes a one-line edit. Flowbite React supplies the accessible primitives (Modal, Dropdown, Alert, Badge).

**Other ways.** A design-system package, CSS modules / styled-components instead of Tailwind utility classes, or copy-pasting markup (quick but inconsistent).

---

## B10. Forms: controlled inputs, local validation, friendly errors

**Where:** `pages/auth/LoginPage.tsx`, `pages/quiz/QuizEditorPage.tsx`, `components/code/CodeWorkspace.tsx:47-79`.

```tsx
const [stdin, setStdin] = useState("");
const [output, setOutput] = useState("");
const [error, setError] = useState("");
const [busy, setBusy] = useState(false);

const run = async () => {
  setBusy(true);
  setError("");
  setOutput("");
  try {
    const { data } = await miscApi.runCode({ code, language, input: stdin });
    setOutput(data.output || "");
    setError(data.error || "");
  } catch (requestError) {
    setError(getErrorMessage(requestError));
  } finally {
    setBusy(false);
  }
};
```

```tsx
<button type="button" onClick={run} disabled={busy || readOnly}>▶ Run</button>
```

**What it means.** A *controlled input* stores its value in React state (`value={stdin}` + `onChange`), so React is the single source of truth. The `busy` flag disables buttons during a request to prevent double submits. `finally` guarantees the spinner stops even on failure.

**Why we do it here.** Forms submit to the Laravel API; the server is the real validator (A4). `getErrorMessage()` unwraps Laravel's `errors` object and shows the first field message instead of the generic "The given data was invalid."

**Other ways.** React Hook Form + Zod (less boilerplate, better performance for large forms), Formik, or native HTML validation (`required`, `type="email"`) for simple cases.

---

## B11. Monaco editor + code runner integration

**Where:** `components/code/CodeWorkspace.tsx:1-120`, `editor/monacoSetup.ts`, `api/misc.ts`.

```tsx
import Editor from "@monaco-editor/react";
import { CODE_LANGUAGES, languageMeta } from "@/editor/monacoSetup";

const { data } = await miscApi.runCodeTests({ code, language, tests });
setTestResults(data.results);
```

```ts
export interface CodeWorkspaceProps {
  code: string;
  onChange: (code: string) => void;
  language?: string;
  languageLocked?: boolean;
  tests?: CodeTest[];
  readOnlyRun?: boolean;
  readOnly?: boolean;
}
```

**What it means.** `@monaco-editor/react` wraps the editor that powers VS Code; `monacoSetup.ts` configures worker imports and the supported language list. The workspace owns the output/test panels and calls two backend endpoints: `/run-code` (one-off run) and `/run-code/tests` (all test cases). Props such as `readOnly` and `languageLocked` let the same component serve the editor, the student play page and the grading review page.

**Why we do it here.** Code questions need a real editor with syntax highlighting, and execution must happen on a server (Laravel → Piston API) so student code cannot run in the teacher's browser or the app server directly.

**Other ways.** CodeMirror, Ace Editor, or a plain `<textarea>`. Execution could be a separate microservice or a queue, which is safer than an HTTP timeout.

---

## B12. Blob downloads and image upload helpers

**Where:** `pages/quiz/MyQuizzesPage.tsx:78-98`, `components/AvatarUploader.tsx`.

```tsx
const { data } = await quizApi.exportJson(quiz.quiz_id);
const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
const url = URL.createObjectURL(blob);
const link = document.createElement("a");
link.href = url;
link.download = `${fileSlug(quiz.title)}.json`;
document.body.appendChild(link);
link.click();
link.remove();
URL.revokeObjectURL(url);
```

**What it means.** A `Blob` is an in-memory file. `createObjectURL` gives it a temporary `blob:` URL, a hidden `<a download>` triggers the save dialog, and `revokeObjectURL` releases the memory. `fileSlug()` turns a title into a safe filename with regexes.

**Why we do it here.** The JSON export endpoint returns data, not a file, so the browser builds the file. CSV exports from the backend use `streamDownload()` instead (A14) — both approaches are valid depending on where the data is generated.

**Other ways.** Have the API send `Content-Disposition: attachment` and link straight to it, or use the File System Access API (`showSaveFilePicker`) in modern browsers.

---

## B13. App shell, theme and routing structure

**Where:** `frontend/src/main.tsx:1-16`, `App.tsx:6-20`, `layouts/AppLayout.tsx:42-44`.

```tsx
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider theme={moonlightTheme}>
      <ThemeInit />
      <App />
    </ThemeProvider>
  </StrictMode>
);
```

```tsx
<div className="flex min-h-screen w-full flex-col bg-white text-slate-700 dark:bg-moon-dark dark:text-slate-300">
```

**What it means.** `main.tsx` is the entry point: it finds `<div id="root">` in `index.html` and mounts React. `StrictMode` deliberately double-invokes some lifecycle methods in development to expose bugs (effects must be safe to run twice — see the `active` flag in B3/B4). `ThemeProvider` + the custom `moonlightTheme` provide Flowbite styling; `dark:` classes switch colours when the theme toggle sets dark mode.

**Why we do it here.** The app has a "MoonLight" dark-first identity, and Flowbite React already supplies accessible components. Keeping theme config in `src/theme/` means colours are defined once.

**Other ways.** Plain Tailwind config with CSS variables, CSS-in-JS, or a third-party UI kit (MUI, shadcn/ui).

## B14. Central question-type metadata (shared by editor, player and reviewer)

**Where:** `frontend/src/config/questionTypes.ts:17-23,267-320`; used in `components/quiz/QuizQuestionTake.tsx:57-67` and `components/assessment/AssessmentReview.tsx:23-35`.

```ts
export const QUESTION_TYPES: QuestionTypeMeta[] = [
  { id: "single_choice", label: "Single choice", hint: "One correct option out of several.", answerMode: "single" },
  // ...
];
```

```ts
export function buildQuestionPayload(draft: QuestionDraft, displayOrder: number): QuestionPayload {
  let config: Record<string, unknown> | null = null;

  if (draft.question_type === "text_input") {
    config = { correct_text: draft.correct_text.trim(), match_mode: draft.match_mode };
  } else if (draft.question_type === "theory") {
    config = { content: draft.theory_content };
  } else if (draft.question_type === "code") {
    config = {
      language: draft.code_language || "js",
      starter_code: draft.starter_code,
      tests: draft.tests.map((test) => ({
        input: test.input, expected_output: test.expected_output, hidden: test.hidden,
      })),
    };
  }

  return { question_text: draft.question_text.trim(), question_type: draft.question_type, display_order: displayOrder, config };
}
```

**What it means.** `QuestionDraft` is a UI-only shape; `buildQuestionPayload()` converts it into the exact JSON the Laravel FormRequest expects, packing type-specific data into the `config` object. One metadata table describes every question type (label, hint, answer mode) and is reused by the editor, the take screen and the review screen.

**Why we do it here.** Quizzes and assessments share question types but have different scoring and payloads. Central metadata prevents three components from each inventing their own switch statement.

**Other ways.** TypeScript *discriminated unions* (`SingleChoiceQuestion | CodeQuestion | TextQuestion`) make invalid field combinations a compile-time error; a schema library (Zod) could generate both the UI metadata and the validator.

---

## B15. Laravel pagination envelope + one `Pagination` component

**Where:** `frontend/src/api/types.ts:457-474`, `components/Pagination.tsx:21-38`, `pages/quiz/QuizBrowsePage.tsx:135-139`.

```ts
export interface Paged<T> {
  data: T[];
  links: { first: string | null; last: string | null; prev: string | null; next: string | null };
  meta: {
    current_page: number; from: number | null; last_page: number;
    path: string; per_page: number; to: number | null; total: number;
  };
}
```

```ts
const wanted = [1, currentPage - 1, currentPage, currentPage + 1, lastPage];
// insert "gap" markers where page numbers are skipped, then render
```

**What it means.** The TypeScript type mirrors Laravel's `paginate()` JSON exactly. Pages copy `meta.current_page`, `meta.last_page` and `meta.total` into local state, then pass them to `<Pagination>`; clicking a page updates the local state (or the URL query), which re-runs the fetch effect from B4.

**Why we do it here.** One shared component renders compact page numbers with ellipses instead of every page from 1 to 500. Keeping the type identical to the backend response means a mismatch is caught by the editor.

**Other ways.** Cursor-based pagination, infinite scroll, or TanStack Query's `useInfiniteQuery` to cache pages automatically.

---

## B16. Notifications as an inbox dropdown, not toasts

**Where:** `components/NotificationBell.tsx:38-90`, mounted at `layouts/AppLayout.tsx:130-132`.

```tsx
const loadCount = useCallback(async () => {
  try {
    const { data } = await miscApi.unreadCount();
    setUnread(data.count ?? 0);
  } catch (err) {
    console.error("Failed to load unread notification count:", err);
    setUnread(0);
  }
}, []);

const handleMarkAllRead = useCallback(async () => {
  try {
    await miscApi.markAllRead();
    setItems((current) => current.map((item) => ({ ...item, is_read: true })));
    setUnread(0);
  } catch (err) { /* ... */ }
}, []);
```

**What it means.** The bell fetches the unread count on mount and the full list only when opened. Marking all read updates local state optimistically (immediately, before waiting for the server) by mapping each item to `is_read: true`.

**Why we do it here.** These are persistent database rows created by teacher/backend actions (A16), not transient messages. A bell with a history is more useful than a toast that disappears.

**Other ways.** `react-hot-toast`/`sonner` for transient success messages plus a separate notification centre; WebSocket push instead of polling the count.

---

## B17. Small helpers, upload/download plumbing and a gotcha

**Where:** `utils/helpers.ts:1-24`, `api/media.ts:4-11`, `components/AvatarUploader.tsx:125-159`.

```ts
export function mediaUrl(path: string | null | undefined, storageBaseUrl = "/storage"): string {
  if (!path) return "";
  if (/^https?:\/\//.test(path)) return path;
  return `${storageBaseUrl}/${path}`.replace(/\/+/g, "/");
}
```

```ts
export const mediaApi = {
  uploadPhoto: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return apiClient.post<Media>("/media", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
};
```

**What it means.** `mediaUrl` turns a stored path into a browser URL and leaves absolute URLs untouched. Uploads must use `FormData` (not JSON) because the backend validates a real file (`file|max:10240`). The avatar uploader also crops the image client-side first.

**Cleanup already done:** an old `isAuthorizedUser()` helper used to live here and read `localStorage.getItem("auth_token")`, but the real token key is `"token"` (see B1) and the function had no call sites. Auth is handled solely by `AuthContext` + `tokenStore`, so the dead helper was removed. If a teacher asks about the token key, point them to `api/client.ts`.

**Other ways.** Direct-to-object-storage presigned uploads; a `file-saver` library for downloads; a single `formatBytes`/`formatDate` utility module (already partly done in `helpers.ts`).

---

## B18. Frequency cheat sheet (what really repeats)

| Construct | Count | Where |
|---|---:|---|
| `useEffect(` | 58 | pages, hooks, context |
| `let active = true` cleanup flag | 29 | async data loaders |
| `finally {` blocks | 77 | submit/load handlers |
| `getErrorMessage(...)` calls | 82 | error handling everywhere |
| `role?.title === ...` checks | 12 | layout + protected pages |
| `inputClasses`-style constants | 13 | forms |
| `glass-moon` class usage | 129 | cards/dialogs |
| lazy page exports | ~37 | `router/lazyPages.ts` |
| route entries | 39 | `router/routes.tsx` |

**The three habits that dominate the frontend:**

1. Load data in `useEffect`, guard stale responses with `active`, always clear loading in `finally`.
2. Turn every API error into one string with `getErrorMessage()`.
3. Keep UI state local (`useState`) and let the backend be the source of truth for roles, scores and deadlines.

---

# PART C — Ready answers for likely teacher questions

### "Walk me through one full request."
> I type a quiz URL. React Router matches the route and lazy-loads the page. `AuthContext` has already restored the user from the saved token. The page's `useEffect` calls `quizApi.show(id)`; axios adds `Bearer <token>` automatically. Laravel matches `/api/v1/quizzes/{quiz}`, runs `optional.sanctum` (so guests can browse public quizzes while a signed-in user is recognised), resolves `Quiz` by its `quiz_id` string, asks `QuizPolicy::view`, eager-loads questions/answers, and returns a `QuizResource` that hides correct answers. React stores the JSON in state and renders it.

### "Why is the backend Laravel and the frontend React?"
> Laravel gives us routing, validation, Eloquent, auth and policies out of the box; React gives us a component-based interactive UI. They talk over a JSON API, so either side could be replaced independently.

### "Why are IDs strings like `QST...` instead of numbers?"
> A `HasCustomId` trait generates readable, prefixed IDs on the `creating` model event and checks for collisions. It makes exports/debugging clearer and avoids guessable sequential IDs. The trade-off is slightly more work in migrations and relationships (explicit key arguments).

### "How do you stop a student from cheating?"
> Several layers: correct answers and hidden code tests are omitted by API Resources; grading happens on the server; the timer start time is HMAC-signed so it cannot be forged; policies and middleware block unauthorized endpoints; route throttles limit abuse. Hiding a button in React is only for UX, not security.

### "What is an API Resource / why not just return the model?"
> It controls the exact JSON shape and can conditionally include fields (`when`, `whenLoaded`, `whenCounted`). Returning a raw model would leak internal columns and correct answers, and would force extra queries when relations are not loaded.

### "What is the N+1 problem?"
> Loading 20 quizzes then reading each quiz's category separately creates 21 queries. `with('category')` eager-loads them in 2. The app uses `with`, `load`, `withCount`, and constrained closures that filter relations per user.

### "Why transactions and locks?"
> An import writes quiz + questions + answers; it must all succeed or all roll back. Party joins and answer submissions are concurrent, so `lockForUpdate()` plus unique indexes prevent two players winning the same race.

### "Why is `useEffect` used so much instead of a data library?"
> The project deliberately kept dependencies small — no React Query. The team built a repeatable pattern (`active` flag, `getErrorMessage`, `finally`). It works but duplicates code; a first answer for "what would you improve?" is to replace it with TanStack Query.

### "What would you refactor next?"
1. Extract a shared `useAsync`/query layer to remove the ~29 repeated `active` fetch effects.
2. Extract a `GradingService` so quiz and assessment grading are not duplicated.
3. Add route-level `<RequireAuth roles={[...]}>` guards (the server checks stay).
4. Use a shared `CsvExporter` for the two near-identical CSV exports.
5. Use React Hook Form + Zod for forms, and enums for question types.
6. Queue code execution instead of holding an HTTP request for it.

### "What is the difference between authentication and authorization here?"
> Authentication = "who are you?" → Sanctum bearer token (`auth:sanctum`, `/api/v1/user`). Authorization = "may you do this?" → role middleware (`admin`, `teacher`), email verification, policies/Gates and owner checks (`abort(403)`).

### "Why `hash_equals` / HMAC instead of plain comparison?"
> `hash_equals` runs in constant time, so an attacker cannot learn the expected value by measuring how long a comparison took. HMAC uses the app secret so a client cannot create a valid signature for a fake start time.

---

## Files worth opening first when revising

| Topic | File |
|---|---|
| API map | `backend/routes/api.php` |
| Middleware aliases | `backend/bootstrap/app.php` |
| Ownership rules | `backend/app/Policies/QuizPolicy.php` |
| Custom IDs | `backend/app/Traits/HasCustomId.php` |
| Resource/hiding answers | `backend/app/Http/Resources/QuizResource.php`, `QuestionResource.php`, `AnswerResource.php` |
| Grading + timer | `backend/app/Http/Controllers/Api/V1/Student/QuizAttemptController.php` |
| Code execution | `backend/app/Services/CodeRunner.php` |
| Frontend entry/routing | `frontend/src/main.tsx`, `App.tsx`, `router/routes.tsx` |
| Auth | `frontend/src/context/AuthContext.tsx`, `api/client.ts` |
| Most repeated page pattern | `frontend/src/pages/quiz/MyQuizzesPage.tsx` |
| Question types | `frontend/src/config/questionTypes.ts` |
| Code editor | `frontend/src/components/code/CodeWorkspace.tsx` |

---

*Tip: search this file with `Ctrl+F` for a term from a teacher's question (for example "policy", "whenLoaded", "active", "throttle", "transaction"). Each section follows the same order: fragment → what it means → why here → other ways.*

---
