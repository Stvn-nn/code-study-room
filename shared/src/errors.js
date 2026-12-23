// Stable error codes. `retryable` tells the client whether repeating the same request may work.
export const ERRORS = Object.freeze({
  PAYLOAD_INVALID: { retryable: false, message: 'That request was not understood.' },
  PAYLOAD_TOO_LARGE: { retryable: false, message: 'That is larger than this room accepts.' },
  UNAUTHENTICATED: { retryable: false, message: 'Rejoin the room to continue.' },
  FORBIDDEN_ROLE: { retryable: false, message: 'Only the host can do that.' },
  ROOM_NOT_FOUND: { retryable: false, message: 'No open room uses that code. Check it with your host.' },
  ROOM_EXPIRED: { retryable: false, message: 'This room has ended.' },
  REMOVED: { retryable: false, message: 'The host removed you from this room. You can join again with the room code.' },
  ROOM_FULL: { retryable: false, message: 'This room is full.' },
  STALE_REVISION: { retryable: true, message: 'The session changed. Showing the latest question.' },
  STALE_ROUND: { retryable: false, message: 'That question is no longer active.' },
  LEVEL_NOT_READY: { retryable: false, message: 'That level is still being prepared.' },
  SESSION_COMPLETE: { retryable: false, message: 'This session is complete. Start another set to continue.' },
  ALREADY_SUBMITTED: { retryable: false, message: 'You already submitted for this question.' },
  NOT_SUBMITTED: { retryable: false, message: 'Submit your own code to compare approaches.' },
  NOT_FOUND: { retryable: false, message: 'That item is not available.' },
  EDITOR_ELSEWHERE: { retryable: false, message: 'You are editing in another tab.' },
  COLLECTION_CLOSED: { retryable: false, message: 'The class submission has closed. You can still submit your own code.' },
  LANGUAGE_UNAVAILABLE: { retryable: false, message: 'This language is not available for this exercise.' },
  RUNNER_UNAVAILABLE: { retryable: true, message: 'Running code is not available right now. Your code is safe.' },
  AI_UNAVAILABLE: { retryable: true, message: 'The AI service is not available right now.' },
  CONSENT_REQUIRED: { retryable: false, message: 'Confirm sharing with the external service first.' },
  UPLOADS_DISABLED: { retryable: false, message: 'Uploads are turned off on this server.' },
  MATERIAL_REJECTED: { retryable: false, message: 'This file could not be read.' },
  REVIEW_REQUIRED: { retryable: false, message: 'Review every question before sharing the set.' },
  HINTS_DISABLED: { retryable: false, message: 'Hints are off for this session.' },
  RATE_LIMITED: { retryable: true, message: 'Give it a moment, then try again.' },
  INTERNAL: { retryable: true, message: 'Something went wrong on our side. Try again.' },
});

export class RoomError extends Error {
  constructor(code, message) {
    const known = Object.hasOwn(ERRORS, code) ? code : 'INTERNAL';
    super(message ?? ERRORS[known].message);
    this.name = 'RoomError';
    this.code = known;
    this.retryable = ERRORS[known].retryable;
  }

  toJSON() {
    return { code: this.code, message: this.message, retryable: this.retryable };
  }
}
