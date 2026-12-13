// The test workers must never make real HTTP requests, even if a test forgets
// to restore a mock only after its Worker waitUntil tasks have finished.
globalThis.fetch=async()=>{
 throw new Error('Tests must mock outbound fetch; network access from a test is disabled.');
};
