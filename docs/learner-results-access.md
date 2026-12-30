# Private learner results access

## Learner workflow

* At the beginning of an online assessment, and again after submission, save the **private personal results code** or copy the private results link. It belongs to one submission, unlike the shared class access code. Do not post it in a class group.
* To return, scan the same class QR code or enter the original assessment access code. Use **Already started or submitted? Check your results**, enter exactly the same full name (capitalisation and extra whitespace are ignored) and personal code. If private access was previously remembered on your personal device, the code can be reused, but the name must still be entered.
* Leave “Remember access” unticked on shared classroom computers. The default credential is kept only in the current browser tab/session; a fresh browser requires the private code. On the submitted page use Sign out on this device to remove the saved credential.
* The result page displays **Awaiting marking**, **Awaiting release**, or **View results**, based on the individual submission and assessment release settings. Use Refresh status. The released result contains the original question paper, personal saved answers and drawings, per-question marks, feedback and grade; provisional grades are not presented as final.
* A private link is a separate unguessable bearer credential. The URL fragment is not sent to the server and is removed on arrival. It grants access only to that submission. Never share the link publicly. The stand-alone **View my results** page accepts the same name and private code or private link.
* Teachers can use **Issue / replace private learner results access** on an individual submitted learner report (including scanned scripts). This rotates the individual token, invalidating the old code. Give the new code only to the learner using an appropriate private channel. Active exams cannot have their access replaced. A previously submitted learner who did not save a code can request one from their teacher.
* Uploaded question papers and original scanned work can be opened from the released result; the authoritative submitted paper remains locked against teacher replacement once learners start. Official mark schemes and expected answers are not exposed by this workflow. Assignment feedback and source-file access respect individual assignment release.

## Verification

Run `node --test tests/learner-return.test.js`. Fixtures have invented teachers, answers and PDFs and do not use learner records or AI provider requests. The tests check same-name and same-assessment authentication, cross-device return, release and withdrawal, preserved PDF bytes/drawings, correct grades, inaccessible schemes, cross-learner access denial, private scanned work, rotated credentials and shared-device retention.
