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

export function languageMeta(language: string): { monaco: string; extension: string; label: string } {
  const found = CODE_LANGUAGES.find((item) => item.value === language);

  return {
    monaco: found?.monaco ?? language,
    extension: found?.extension ?? "txt",
    label: found?.label ?? language.toUpperCase(),
  };
}
