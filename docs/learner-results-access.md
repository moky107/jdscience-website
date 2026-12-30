# Private learner results access

## Learner workflow

* At sign-in, the learner records the generated random 24-character personal secret and enters it to confirm. This secret belongs to the learner’s individual attempt. It is not the shared class assessment access code. Leave the “Remember active assessment access” option unticked on shared computers.
* The class QR or six-character assessment code still opens the assessment. To return to an active attempt on another device, enter the same name (capitalisation and whitespace are ignored) and personal secret. The private secret is stored only as a keyed hash; the separate in-exam session key can be rotated on recovery.
* Answers can be marked automatically after submission, but marks, grades and feedback remain private until the examiner explicitly selects **Release results** in the teacher results dashboard. Teacher reports are unaffected.
* After releasing, the teacher receives a separate 16-character **result code** for that assessment. Share it only with the intended class. The code is not available from the public assessment lookup, learner exam session or QR.
* Learners use the original class QR or **View my results**, enter the result code, their same full name and their private personal secret. All three must match. A class result code alone, the original assessment code or a sitting-session token cannot retrieve any marks or feedback. The result credential grants access only to that learner’s submitted work and expires after one hour; it is not saved persistently.
* The teacher can withdraw the release. Previously issued grants and the former result code stop working for subsequent authenticated requests. Releasing again generates a different result code. Documents already downloaded cannot be recalled; previously issued short-lived private file links expire normally.
* **Issue / replace private learner results access** lets the teacher securely provide a replacement individual recovery code after submission, including physical scanned work or older attempts. Send it privately to the learner. This invalidates the old personal secret and all old result grants for that learner. The learner still needs the teacher’s result code and matching name. Older UUID.token codes/private links are accepted only as a credential for legacy/reissued submissions; links cannot bypass the name or result code.
* For general assignments, feedback remains individually teacher-approved. Publishing the first individual feedback also creates the shared result code; each learner still sees only their own released feedback.
* Markit remains teacher-only. Questions, expected answers and schemes are never included in learner result data except assignment criteria explicitly intended for learners.
* Production’s R2 document store supports the new fields without migration. If using the optional Supabase backend, apply `20261230_private_result_codes.sql` before deploying the new code.

## Verification

Run `node --test tests/learner-return.test.js tests/assessment-centre-api.test.js tests/assessment-assignment.test.js`. Fixtures use synthetic records and mocked AI responses, not learner data. Tests exercise explicit release, status/own-response acknowledgements, cross-learner access denial, wrong and absent names/secrets/codes, legacy reissue, code rotation, withdrawal, original documents, auto-marking and assignment feedback.
