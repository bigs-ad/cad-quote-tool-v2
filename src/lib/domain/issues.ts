import type { AppIssue } from "./types";

export function errorIssue(code: string, message: string, source?: string, field?: string): AppIssue {
  return {
    severity: "error",
    code,
    message,
    source,
    field
  };
}

export function warningIssue(code: string, message: string, source?: string, field?: string): AppIssue {
  return {
    severity: "warning",
    code,
    message,
    source,
    field
  };
}

