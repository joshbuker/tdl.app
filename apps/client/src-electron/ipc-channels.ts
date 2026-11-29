// The IPC channel names, shared by the main process and the preload. Only names here, so the
// preload bundles no Zod or handler code.
export const IPC = {
  dbExec: 'tdl:db:exec',
  dbBatch: 'tdl:db:batch',
  tokenLoad: 'tdl:token:load',
  tokenSave: 'tdl:token:save',
} as const;
