import { ApiError } from "../api";

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const details = error.details.length > 0 ? ` ${error.details.join("；")}` : "";
    return `${error.message}${details}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "操作失败，请稍后重试。";
}
