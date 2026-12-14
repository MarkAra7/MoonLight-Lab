import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import jsonWorker from "monaco-editor/language/json/json.worker.js?worker";
import cssWorker from "monaco-editor/language/css/css.worker.js?worker";
import htmlWorker from "monaco-editor/language/html/html.worker.js?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker.js?worker";

const environment = self as unknown as {
  MonacoEnvironment: { getWorker: (moduleId: string, label: string) => Worker };
};

environment.MonacoEnvironment = {
  getWorker(_moduleId: string, label: string): Worker {
    switch (label) {
      case "json":
        return new jsonWorker();
      case "css":
      case "scss":
      case "less":
        return new cssWorker();
      case "html":
      case "handlebars":
      case "razor":
        return new htmlWorker();
      case "typescript":
      case "javascript":
        return new tsWorker();
      default:
        return new editorWorker();
    }
  },
};

loader.config({ monaco });

export const CODE_LANGUAGES = [
  { value: "js", label: "JavaScript", extension: "js", monaco: "javascript" },
  { value: "ts", label: "TypeScript", extension: "ts", monaco: "typescript" },
  { value: "html", label: "HTML", extension: "html", monaco: "html" },
  { value: "css", label: "CSS", extension: "css", monaco: "css" },
  { value: "html_css", label: "HTML + CSS", extension: "html", monaco: "html" },
  { value: "py", label: "Python", extension: "py", monaco: "python" },
  { value: "java", label: "Java", extension: "java", monaco: "java" },
  { value: "cpp", label: "C++", extension: "cpp", monaco: "cpp" },
  { value: "c", label: "C", extension: "c", monaco: "c" },
  { value: "go", label: "Go", extension: "go", monaco: "go" },
  { value: "rs", label: "Rust", extension: "rs", monaco: "rust" },
  { value: "rb", label: "Ruby", extension: "rb", monaco: "ruby" },
  { value: "php", label: "PHP", extension: "php", monaco: "php" },
  { value: "sql", label: "SQL", extension: "sql", monaco: "sql" },
  { value: "sh", label: "Bash", extension: "sh", monaco: "shell" },
] as const;

export type CodeLanguage = (typeof CODE_LANGUAGES)[number]["value"];

export const CODE_STARTER_TEMPLATES: Partial<Record<CodeLanguage, string>> = {
  html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>My Page</title>
  <style>
    body {
      font-family: system-ui, sans-serif;
      margin: 40px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <h1>Hello, world!</h1>
  <p>Start building your page here.</p>
</body>
</html>
`,
  css: `body {
  font-family: system-ui, sans-serif;
  margin: 0;
  padding: 40px;
  background: #f8fafc;
  color: #1f2937;
}

h1 {
  color: #2563eb;
}

.card {
  background: white;
  padding: 16px;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}
`,
  html_css: `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>My Page</title>
  <link rel="stylesheet" href="app.css" />
</head>
<body>
  <main class="card">
    <h1>Hello, world!</h1>
    <p>Start building your page here.</p>
    <button class="btn">Click me</button>
  </main>
</body>
</html>

/* --- CSS --- */
body {
  font-family: system-ui, sans-serif;
  margin: 0;
  padding: 40px;
  background: #f8fafc;
  color: #1f2937;
}

.card {
  max-width: 560px;
  margin: 0 auto;
  background: white;
  padding: 24px;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

h1 {
  margin-top: 0;
  color: #2563eb;
}

.btn {
  border: 0;
  border-radius: 8px;
  padding: 10px 16px;
  background: #2563eb;
  color: white;
  font-weight: 600;
  cursor: pointer;
}
`,
};

export function languageMeta(language: string): { monaco: string; extension: string; label: string; filename: string } {
  const found = CODE_LANGUAGES.find((item) => item.value === language);
  const extension = found?.extension ?? "txt";
  const filename =
    found?.value === "html" ? "index.html" :
    found?.value === "css" ? "app.css" :
    found?.value === "html_css" ? "index.html" :
    `main.${extension}`;

  return {
    monaco: found?.monaco ?? language,
    extension,
    label: found?.label ?? language.toUpperCase(),
    filename,
  };
}

export function isWebLanguage(language: string): boolean {
  return language === "html" || language === "css" || language === "html_css";
}

const WEB_CSS_MARKER = "/* --- CSS --- */";
const WEB_CSS_SEPARATOR = `\n${WEB_CSS_MARKER}\n`;

export function splitWebProject(code: string): { html: string; css: string } {
  const index = code.indexOf(WEB_CSS_SEPARATOR);
  if (index !== -1) {
    return { html: code.slice(0, index), css: code.slice(index + WEB_CSS_SEPARATOR.length) };
  }

  const raw = code.indexOf(WEB_CSS_MARKER);
  if (raw === -1) {
    const trimmed = code.trim();
    if (trimmed.startsWith("<") || trimmed.includes("<!doctype") || trimmed.includes("<html")) {
      return { html: code, css: "" };
    }
    if (trimmed === "") {
      return { html: CODE_STARTER_TEMPLATES.html ?? "", css: CODE_STARTER_TEMPLATES.css ?? "" };
    }
    return { html: CODE_STARTER_TEMPLATES.html ?? "", css: code };
  }

  const before = code.slice(0, raw);
  const after = code.slice(raw + WEB_CSS_MARKER.length);
  const html = before.endsWith("\n") ? before.slice(0, before.endsWith("\r\n") ? -2 : -1) : before;
  const css = after.startsWith("\n") ? after.slice(1) : after.startsWith("\r\n") ? after.slice(2) : after;
  return { html, css };
}

export function joinWebProject(html: string, css: string): string {
  return `${html}${WEB_CSS_SEPARATOR}${css}`;
}
