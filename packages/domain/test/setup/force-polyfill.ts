import { Temporal } from 'temporal-polyfill/implementation';

// Replaces the built-in Temporal (Node 26 has one) with the polyfill, for the polyfilled project.
(globalThis as { Temporal?: unknown }).Temporal = Temporal;
