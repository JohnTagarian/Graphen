/** Human names for Studio job kinds, shared by Activity and Overview. Unknown kinds fall back to the raw kind. */
export const jobLabels: Record<string, string> = {
  ingest: 'Import', prepare: 'Prepare preview', activate: 'Activation', capture_snapshot: 'Snapshot', query: 'Query', report: 'Impact report',
  question_set_write: 'Question set', setup: 'Setup', provider_test: 'Provider test', document_update: 'Edit details', deactivate: 'Deactivation', delete: 'Deletion',
};
export const jobLabel = (kind: string) => jobLabels[kind] ?? kind;
