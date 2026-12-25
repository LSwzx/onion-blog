import type {
  OperationPreview,
  OperationRequest,
  OperationSuccess,
} from "../../../shared/admin-contract";
import { apiRequest } from "../api";

export async function validateOperation(
  operation: OperationRequest,
  idempotencyKey: string,
): Promise<OperationPreview> {
  return apiRequest<OperationPreview>("/api/validate", {
    method: "POST",
    body: operation,
    idempotencyKey,
  });
}

export async function executeOperation(
  operation: OperationRequest,
  commitMessage: string,
  idempotencyKey: string,
): Promise<OperationSuccess> {
  return apiRequest<OperationSuccess>("/api/operations", {
    method: "POST",
    body: { operation, commitMessage },
    idempotencyKey,
  });
}
