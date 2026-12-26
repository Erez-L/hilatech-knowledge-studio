import { deleteAccountRows, type AccountDeletionResult } from "@hilatech-ks/database";
import { log } from "@hilatech-ks/shared";
import type { Services } from "./services.ts";

const FILES_AT_ONCE = 8;
const ATTEMPTS = 3;

/**
 * Deletes a person's account and what is only theirs (see deleteAccountRows), then the stored
 * files of the deleted documents. The rows go first, so nothing can be read or answered from any
 * more even when the storage is not reachable; a file that could not be removed is logged with
 * its organization, whose whole `org/<id>/` prefix can then be cleared by an operator.
 */
export async function deleteAccount(
  services: Pick<Services, "db" | "storage">,
  input: { userId: string; confirmedOrganizationIds: string[]; correlationId: string },
): Promise<{ status: AccountDeletionResult["status"]; filesLeft: number }> {
  const result = await deleteAccountRows(services.db, input);
  if (result.status !== "deleted") return { status: result.status, filesLeft: 0 };

  const waiting = [...result.storageKeys];
  let filesLeft = 0;
  const removeFiles = async () => {
    for (let file = waiting.pop(); file; file = waiting.pop()) {
      const { key, organizationId } = file;
      let removed = false;
      for (let attempt = 1; attempt <= ATTEMPTS && !removed; attempt++) {
        removed = await services.storage.delete(key).then(() => true, () => false);
      }
      if (removed) continue;
      filesLeft += 1;
      log("error", "storage.delete_failed", { organizationId, correlationId: input.correlationId });
    }
  };
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, removeFiles));
  log("info", "account.deleted", {
    organizationsDeleted: result.organizationsDeleted,
    organizationsLeft: result.organizationsLeft,
    documents: result.storageKeys.length,
    filesLeft,
    correlationId: input.correlationId,
  });
  return { status: "deleted", filesLeft };
}
