# 🌙 MoonLight Lab



MoonLight Lab apvieno viktorīnu veidošanu, automātisku vērtēšanu, klašu pārvaldību, pārbaudes darbus un dzīvās spēles vienā vietā. To var palaist lokāli vai savā serverī — bez abonementiem un bez datu nodošanas trešajām pusēm.

---

## Kādu problēmu risina?

Skolotājiem pārbaudes darbu veidošana un labošana aizņem daudz laika, bet skolēniem tradicionālās viktorīnas bieži šķiet garlaicīgas. Atsevišķi rīki (Google Forms, Kahoot, Quizlet u. c.) ir sadrumstaloti, maksas vai glabā datus ārpus skolas kontroles.

**MoonLight Lab risina šo problēmu, apvienojot vienā platformā:**

- viktorīnu un pārbaudes darbu veidošanu ar 6 jautājumu veidiem;
- automātisku vērtēšanu un skolotāja manuālu vērtēšanu tur, kur tas nepieciešams;
- klašu pārvaldību ar pievienošanās kodiem un uzdevumu piešķiršanu;
- dzīvās daudzspēlētāju spēles ar rezultātu tabulu;
- skolēnu progresu, mēģinājumu vēsturi un statistiku;
- viktorīnu importu/eksportu JSON formātā;

---

## Galvenās iespējas

### Viktorīnas un pārbaudes darbi

- 6 jautājumu veidi: **viena atbilde**, **vairākas atbildes**, **patiess/nepatiess**, **īsā atbilde**, **teorija** un **programmēšanas uzdevums**.
- Viktorīnas melnraksta, publicēšanas un arhivēšanas statusi.
- Viena lapa vai pa vienam jautājumam režīms, laika ierobežojums, grūtības pakāpe, valoda un kategorijas.
- Pārbaudes darbi ar punktiem un manuālu vērtēšanu.
- JSON imports un eksports — ērti dublēšanai vai pārnesei starp instalācijām.
- Programmēšanas uzdevumi ar sākuma kodu un testiem (JavaScript, Python, Java, C++, C, Ruby, Go, Rust, TypeScript, PHP, SQL, Bash).

### Mācību process

- Klases ar pievienošanās kodu, skolēnu apstiprināšanu un uzdevumu piešķiršanu.
- Skolēnu mēģinājumu vēsture, rezultāti un skolotāja vērtējums.
- Dzīvā **Party** spēle ar istabas kodu, reāllaika jautājumiem un rezultātu tabulu.
- Vērtējumi, komentāri, skatījumu statistika un meklēšana.
- Paziņojumi, profili, avatari un gaišs/tumšs dizains.

### Lietotāju lomas

| Loma | Galvenās iespējas |
| --- | --- |
| **Admin** | Lietotāju, lomu un kategoriju pārvaldība |
| **Teacher** | Klašu veidošana, uzdevumi, pārbaudes darbi, vērtēšana, rezultātu eksports |
| **Student** | Klašu pievienošanās, uzdevumu pildīšana, rezultātu apskate |
| **Individual** | Savu viktorīnu veidošana, spēlēšana un statistika |

---

## Tehnoloģijas

| Slānis | Tehnoloģijas |
| --- | --- |
| **Backend** | Laravel 11, PHP 8.2+, Laravel Sanctum |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS 4, Flowbite React, Monaco Editor |
| **Datu bāze** | MySQL 8.4 (Docker) vai SQLite (lokālai izstrādei) |
| **Infrastruktūra** | Docker Compose, Nginx, PHP-FPM, Mailpit |
| **Koda izpilde** | [Piston](https://github.com/engineer-man/piston) API (koda izpildes serviss) |

**Arhitektūra:**

```text
Pārlūks (React SPA)
    │  /api/v1  (Bearer token)
    ▼
Laravel API (:8000)
    ├── MySQL / SQLite
    ├── Piston API (koda uzdevumi)
    └── SMTP (Mailpit lokalajā vidē / īsts pasta serviss produkcībā)
```

> **Par Piston:** projekts un pašhostēšanas instrukcijas ir [GitHub repozitorijā](https://github.com/engineer-man/piston), bet API dokumentācija — [piston.readthedocs.io](https://piston.readthedocs.io/en/latest/api-v2/). Skatiet arī sadaļu [Programmēšanas uzdevumu izpilde](#programmēšanas-uzdevumu-izpilde).

---

## Ātrā uzstādīšana ar Docker (ieteicams)

### Priekšnosacījumi

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) ar Docker Compose v2
- Brīvi porti **8000**, **8080**, **8025** un **3307**
- Interneta savienojums pirmajai būvēšanai

### 1. solis — lejupielādēt projektu

```powershell
git clone <repositārija-URL> "MoonLight Lab"
cd "MoonLight Lab"
```

Ja projekts jau ir datorā, vienkārši atveriet tā saknes mapi.

### 2. solis — izveidot Docker vides failu

**PowerShell:**

```powershell
Copy-Item .env.docker.example .env.docker
```

**Git Bash / macOS / Linux:**

```bash
cp .env.docker.example .env.docker
```

Fails `.env.docker` satur lokālās paroles un **nav jākomitē** — tas jau ir iekļauts `.gitignore`.

### 3. solis — ģenerēt `APP_KEY`

Ieteicams iestatīt fiksētu atslēgu, lai tā nemainītos katrā konteinera palaišanā:

```powershell
php -r "echo 'base64:'.base64_encode(random_bytes(32)).PHP_EOL;"
```

Ja PHP lokāli nav instalēts:

```powershell
docker run --rm php:8.4-cli php -r "echo 'base64:'.base64_encode(random_bytes(32)).PHP_EOL;"
```

Iegūto vērtību ierakstiet `.env.docker` faila rindā:

```dotenv
APP_KEY=base64:...
```

> Ja `APP_KEY` atstāj tukšu, backend to automātiski ģenerēs startēšanas laikā, taču tad katrā konteinera atjaunošanā atslēga var mainīties un lietotājiem būs jāpiesakās no jauna.

### 4. solis — palaist

```powershell
docker compose up --build -d
```

Pirmā palaišana var aizņemt **2–5 minūtes** (Docker image būvēšana, Composer un npm instalācija).

Pārbaudīt statusu:

```powershell
docker compose ps
```

Backend startēšanas laikā automātiski izpilda datu bāzes migrācijas un sēklas datus, tāpēc atsevišķi nekas nav jādara.

### 5. solis — atvērt lietotni

| Serviss | Adrese |
| --- | --- |
| **Lietotne (frontend)** | <http://localhost:8080> |
| **API (backend)** | <http://localhost:8000> |
| **API veselības pārbaude** | <http://localhost:8000/up> |
| **Mailpit (e-pastu skatītājs)** | <http://localhost:8025> |
| **MySQL** | `localhost:3307` |

### Demo konti

Sēklas dati izveido lietotājus ar paroli **`password`**:

| Loma | E-pasts |
| --- | --- |
| Admin | `admin@moonlightquiz.com` |
| Teacher | `teacher@moonlightquiz.com` |
| Student | `student@moonlightquiz.com` |
| Individual | `individual@moonlightquiz.com` |

Papildus tiek izveidoti `student2@moonlightquiz.com` un `student3@moonlightquiz.com`, kā arī demo viktorīnas, kategorijas un klases.

> ⚠️ **Produkcijā pirms lietošanas nomainiet demo paroles un noņemiet demo datus.**

### Noderīgas Docker komandas

```powershell
# Skatīt backend žurnālus
docker compose logs -f backend

# Apturēt, saglabājot datus
docker compose down

# Apturēt un izdzēst arī MySQL datus
docker compose down -v

# Palaist Artisan komandu konteinerī
docker compose exec backend php artisan migrate
```

---

## Lokālā izstrāde bez Docker

### Priekšnosacījumi

- **PHP 8.2+** (ieteicams 8.4) ar paplašinājumiem: `pdo_sqlite` vai `pdo_mysql`, `mbstring`, `gd`, `zip`, `intl`, `fileinfo`
- **Composer 2**
- **Node.js 22 LTS+** un npm
- **SQLite** (vienkāršākajai palaišanai) vai **MySQL 8**

### 1. solis — backend

Atveriet pirmo termināli:

```powershell
cd backend
composer install
Copy-Item .env.example .env
php artisan key:generate
New-Item -ItemType File database\database.sqlite -Force
php artisan migrate --seed
php artisan storage:link
php artisan serve
```

**Git Bash / macOS / Linux:**

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
touch database/database.sqlite
php artisan migrate --seed
php artisan storage:link
php artisan serve
```

Backend būs pieejams <http://localhost:8000>. API bāzes ceļš ir `/api/v1`.

> `php artisan serve` pēc noklusējuma izmanto portu **8000**. Frontend izstrādes proxy ir konfigurēts tieši uz šo portu, tāpēc to nemainiet bez `frontend/vite.config.js` pielāgošanas.

> **Windows:** `php artisan storage:link` var prasīt administratora tiesības vai ieslēgtu Developer Mode. Ja saite neizveidojas, palaidiet termināli kā administrators vai ieslēdziet Windows Developer Mode.

### 2. solis — frontend

Atveriet otru termināli:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env
npm run dev
```

Atveriet <http://localhost:5173>.

Vite izstrādes serveris automātiski pārsūta `/api` un `/storage` pieprasījumus uz `http://localhost:8000`.

### Ko darīt ar e-pastiem lokāli?

Pēc noklusējuma `backend/.env.example` izmanto `MAIL_MAILER=log`. Tas nozīmē, ka verifikācijas kodi un cita pasta saturs tiek ierakstīts:

```text
backend/storage/logs/laravel.log
```

Meklējiet žurnālā verifikācijas kodu. **Docker vidē** e-pasti nonāk Mailpit: <http://localhost:8025>.

Ja vēlaties citu pasta servisu (piem., Mailtrap), nomainiet `backend/.env` failā `MAIL_*` vērtības.

> Jaunreģistrētiem lietotājiem e-pasts ir jāapstiprina, pirms viņi var veidot viktorīnas. Demo konti jau ir apstiprināti.

### Programmēšanas uzdevumu izpilde

Koda jautājumi netiek izpildīti pašā Laravel procesā. `backend/app/Services/CodeRunner.php` sūta kodu uz [Piston](https://github.com/engineer-man/piston) API.

> ⚠️ **Svarīgi:** dažas publiski mitinātas Piston instances kopš 2026. gada 15. februāra pieņem tikai whitelist sarakstā iekļautos pieprasījumus un citiem atgriež `401`. Tāpēc koda uzdevumi bez papildu konfigurācijas var nedarboties.

Lai koda uzdevumi strādātu:

1. **Pieprasiet whitelisting** — skatiet sadaļu “Public API” [Piston GitHub repozitorijā](https://github.com/engineer-man/piston#public-api).
2. **Pašhostējiet Piston** — instrukcijas un API dokumentācija:
   - <https://github.com/engineer-man/piston>
   - <https://piston.readthedocs.io/en/latest/api-v2/>

Pašhostēšanas gadījumā `CodeRunner.php` failā esošā adrese ir jānomaina uz sava Piston servera adresi (piem., `http://localhost:2000/api/v2/execute`). Pašlaik tā ir iekodēta tieši failā.

### MySQL izmantošana lokālajā vidē

Ja nevēlaties SQLite, izveidojiet MySQL datu bāzi un nomainiet `backend/.env`:

```dotenv
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=moonlight
DB_USERNAME=moonlight
DB_PASSWORD=your_password
```

Pēc tam palaidiet:

```powershell
php artisan migrate --seed
```

Ja izmantojat tikai Docker MySQL konteineru, tas ir pieejams uz `127.0.0.1:3307`. Datu bāzes nosaukums, lietotājs un paroles ir norādītas `.env.docker` failā.

---

## Svarīgākie vides mainīgie

### Backend (`backend/.env` vai `.env.docker`)

| Mainīgais | Nozīme |
| --- | --- |
| `APP_KEY` | Laravel šifrēšanas atslēga; jāģenerē vienreiz |
| `APP_URL` | Backend publiskā adrese |
| `FRONTEND_URL` | Frontend adrese (izmanto e-pastu saitēs) |
| `DB_CONNECTION`, `DB_*` | Datu bāzes savienojums |
| `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT` | E-pastu sūtīšana |
| `SANCTUM_STATEFUL_DOMAINS` | Atļautie SPA domēni |
| `VERIFICATION_EXPIRE_MINUTES` | Verifikācijas koda derīguma laiks |

### Frontend (`frontend/.env`)

| Mainīgais | Noklusējums | Nozīme |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api` | API bāzes URL |
| `VITE_STORAGE_BASE_URL` | `/storage` | Augšupielādēto failu bāzes URL |

---

## Testi un būvēšana

### Backend

```powershell
cd backend
php artisan test
```

Testi izmanto SQLite atmiņā (`phpunit.xml`), tāpēc atsevišķa testu datu bāze nav jāveido.

### Frontend

```powershell
cd frontend
npm run lint
npm run build
```

Sagatavotie faili nonāk `frontend/dist/` mapē.

---

## Projekta struktūra

```text
MoonLight Lab/
├── backend/                  Laravel API
│   ├── app/
│   │   ├── Http/Controllers/ API kontrolieri
│   │   ├── Models/           Eloquent modeļi
│   │   ├── Policies/         Piekļuves noteikumi
│   │   └── Services/         Koda izpildes serviss
│   ├── database/
│   │   ├── migrations/       Datu bāzes shēma
│   │   └── seeders/          Demo dati un sākotnējās vērtības
│   ├── docker/               Nginx, PHP-FPM un entrypoint konfigurācija
│   ├── routes/api.php        API maršruti
│   └── tests/                Funkcionālie testi
├── frontend/                 React SPA
│   ├── src/
│   │   ├── api/              API klienti
│   │   ├── components/       Atkārtoti lietojamas komponentes
│   │   ├── pages/            Lapas pēc lomām
│   │   ├── router/           Maršruti
│   │   └── config/           Konfigurācija un jautājumu tipi
│   └── docker/               Nginx konfigurācija
├── docker-compose.yml        MySQL, Mailpit, backend un frontend
├── .env.docker.example       Docker vides paraugs
└── README.md
```

---

## API īsumā

- Bāzes ceļš: **`/api/v1`**
- Autentifikācija: `Authorization: Bearer <token>` (tokenu atgriež `POST /api/v1/login`)
- Publiskie maršruti: viktorīnu saraksts, kategorijas, profili, Party istabu stāvoklis
- Ar autentifikāciju: viktorīnu veidošana, klases, uzdevumi, pārbaudes darbi, rezultāti, komentāri, vērtējumi
- Admina tiesības: kategoriju pārvaldība un lomu piešķiršana (`/admin/roles`)
- Skolotāja tiesības: `/teacher/*` maršruti (klases, uzdevumi, pārbaudes darbi, vērtēšana)
- Veselības pārbaude: `GET /up`

Pilns maršrutu saraksts: [`backend/routes/api.php`](backend/routes/api.php).

---

## Biežākās problēmas

### `Port is already allocated`

Kāds no portiem **8000**, **8080**, **8025** vai **3307** jau tiek izmantots. Apturiet konfliktu izraisošo programmu vai nomainiet portus `docker-compose.yml` failā.

### `No application encryption key has been specified`

Ģenerējiet `APP_KEY` (skatiet Docker 3. soli) un pārstartējiet backend:

```powershell
docker compose restart backend
```

### Docker backend ir `unhealthy` pirmajā palaišanā

MySQL pirmoreiz inicializējas lēni. Paskatieties žurnālus:

```powershell
docker compose logs -f backend
docker compose logs -f mysql
```

Backend pats atkārto migrācijas līdz 20 reizēm. Ja problēma saglabājas, pārbaudiet, vai `.env.docker` datu bāzes paroles sakrīt ar `MYSQL_*` vērtībām.

### Pēc atjaunošanas visi lietotāji ir izrakstīti

Mainījies `APP_KEY` (piemēram, tas bija tukšs un tika ģenerēts no jauna). Iestatiet fiksētu `APP_KEY` un pārstartējiet. Lietotājiem būs jāpiesakās vēlreiz.

### E-pasts ar verifikācijas kodu nenāk

- **Docker:** atveriet <http://localhost:8025> (Mailpit).
- **Lokāli:** pārbaudiet `backend/storage/logs/laravel.log`.
- Pārliecinieties, ka `MAIL_MAILER` un `MAIL_*` vērtības ir pareizas.

### Programmatūras uzdevums atgriež `Execution service unavailable (status: 401)`

Dažas publiski mitinātas Piston instances kopš 2026. gada 15. februāra pieņem tikai whitelist sarakstā iekļautos pieprasījumus. Iespējamie risinājumi:

- pieprasīt piekļuvi saskaņā ar [Piston “Public API” piezīmi](https://github.com/engineer-man/piston#public-api);
- pašhostēt Piston un norādīt savu adresi `backend/app/Services/CodeRunner.php` failā.

Plašāk skatiet sadaļu [Programmēšanas uzdevumu izpilde](#programmēšanas-uzdevumu-izpilde).

### Programmatūras uzdevums atgriež `Could not reach the execution service`

Backend nevar sazināties ar Piston serveri — pārbaudiet interneta savienojumu vai, ja izmantojat pašhostētu Piston, tā pieejamību un adresi `CodeRunner.php` failā.

### Frontend rāda 404 vai API kļūdas lokālajā vidē

- Pārliecinieties, ka backend darbojas uz <http://localhost:8000>.
- Pārbaudiet, ka `frontend/.env` nav norādīts nepareizs `VITE_API_BASE_URL`.
- Pārstartējiet Vite pēc `.env` izmaiņām.

### `Permission denied` uz `storage` mapi (Linux/macOS)

```bash
chmod -R ug+rwX backend/storage backend/bootstrap/cache
```

---

## Statuss

Projekts ir aktīvas izstrādes stadijā. Backend funkcionalitāte ir pārklāta ar funkcionālajiem testiem (`backend/tests/Feature`), tostarp autentifikāciju, viktorīnu drošību, klašu pārvaldību, pārbaudes darbiem, Party spēli un koda jautājumiem.
