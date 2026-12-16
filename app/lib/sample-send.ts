// Sample 2: nothing for a sample job leaves the app. The server answers 409 sample_no_send to any send; the pages say the same sentence
// before they ask, and the frame draws it on a sample job.
export const SAMPLE_NO_SEND = "Sample job: nothing for a sample job leaves the app.";

/** True when a job's head (GET /api/projects/:id) says it is the sample job. */
export const isSampleHead = (h: unknown): boolean => typeof h === "object" && h !== null && (h as { sample?: unknown }).sample === true;
