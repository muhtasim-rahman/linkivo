/**
 * Linkivo — js/core/security-gate.js  (v2.5.3, v2.6.2)
 * Purpose: the clock of the Security popups' window (see features/lock/security-popups.js). Kept apart so the app lock can reset it without importing the popups.
 *          v2.6.2 (owner): the window is 3 minutes (was 30 seconds). Folder lock settings also need the folder code once per window (`markVaultVerified`).
 *          The app PIN that opened the window is kept IN MEMORY ONLY, for the window, so a later step (turning folder lock on) does not ask for it a second time. It is
 *          never saved, never logged, forgotten when the window ends, when the app locks, and as soon as the step that needs it has used it.
 * API: GATE_MS   markSecurityVerified(pin?)   securityVerifiedRecently(ms) -> boolean   verifiedPin(ms?) -> string|null   forgetVerifiedPin()
 *      markVaultVerified()   vaultVerifiedRecently(ms) -> boolean   resetSecurityGate()
 */
export const GATE_MS = 180000;
let at = 0, pinMemo = null, vaultAt = 0;
export const markSecurityVerified = (pin = null) => { at = Date.now(); pinMemo = typeof pin === 'string' && /^\d{4,8}$/.test(pin) ? pin : null; };
export const securityVerifiedRecently = (ms) => Date.now() - at < ms;
export const verifiedPin = (ms = GATE_MS) => (pinMemo && Date.now() - at < ms ? pinMemo : null);
export const forgetVerifiedPin = () => { pinMemo = null; };
export const markVaultVerified = () => { vaultAt = Date.now(); };
export const vaultVerifiedRecently = (ms = GATE_MS) => Date.now() - vaultAt < ms;
export const resetSecurityGate = () => { at = 0; pinMemo = null; vaultAt = 0; };
