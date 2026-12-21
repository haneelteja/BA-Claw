import type { JobType, JobPayloadMap } from "@/lib/jobs/types";
import { handleExtractCandidates } from "./handlers/extractCandidates";
import { handlePromoteProvisionalDecisions } from "./handlers/promoteProvisionalDecisions";
import { handleSweepActionItemOverdue } from "./handlers/sweepActionItemOverdue";
import { handleSweepClarificationAgeing } from "./handlers/sweepClarificationAgeing";
import { handleSweepDeliveryTimeout } from "./handlers/sweepDeliveryTimeout";
import { handleSweepMeetingIngestionSla } from "./handlers/sweepMeetingIngestionSla";
import { handleEmbedObject } from "./handlers/embedObject";
import { handleRetentionPurge } from "./handlers/retentionPurge";
import { handleSyncAgileStudio } from "./handlers/syncAgileStudio";

type Handler = (payload: unknown) => Promise<void>;

export const handlers: Record<JobType, Handler> = {
  extract_candidates: (payload) =>
    handleExtractCandidates(payload as JobPayloadMap["extract_candidates"]),
  promote_provisional_decisions: (payload) =>
    handlePromoteProvisionalDecisions(payload as JobPayloadMap["promote_provisional_decisions"]),
  sweep_action_item_overdue: () => handleSweepActionItemOverdue(),
  sweep_clarification_ageing: () => handleSweepClarificationAgeing(),
  sweep_delivery_timeout: () => handleSweepDeliveryTimeout(),
  sweep_meeting_ingestion_sla: () => handleSweepMeetingIngestionSla(),
  embed_object: (payload) => handleEmbedObject(payload as JobPayloadMap["embed_object"]),
  retention_purge: () => handleRetentionPurge(),
  sync_agile_studio: (payload) =>
    handleSyncAgileStudio(payload as JobPayloadMap["sync_agile_studio"]),
};
