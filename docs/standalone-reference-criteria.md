# Standalone scan marking: verified reference-based draft criteria

This server module is intended for teacher-authorised practice or mock assessments when an uploaded or teacher-authored mark scheme is not available. It does not establish official question-level marking rules or official grades. Every draft criterion must be approved by the teacher, and the resulting marking remains advisory and subject to teacher review before release.

## Module contract

`api/_lib/standaloneReference.js` exports:

```js
const draft = await draftReferenceCriteria({
  subject: 'Chemistry',
  qualification: 'GCSE',
  board: 'AQA',
  topic: 'Atomic structure',
  questionContext: '', // optional teacher-approved, non-identifying question-source context
  questions: [
    { label: '1(a)', prompt: 'State the relative electrical charge of a proton.', maximum: 1 }
  ]
}, { key: providerKey, gateway: true });
```

The result is `{ criteria, sources, draft: true, requiresReview: true, questions, sourceSummary }`. It contains validated per-question point or mark-band criteria for exact teacher-approved labels and maxima, with verified reference URLs. It does not assign a mark or grade to a learner, create boundaries or represent official examiner criteria. A maximum of 20 questions may be requested at once; divide longer assessments into batches and preserve all draft/source references for review. It raises a clear error when the source, question context, level, mark allocation or provider cannot be verified; request teacher criteria instead.

## Data separation and provenance

The API caller must confirm permission to research non-identifying curriculum metadata, approve the question wording, topic/qualification/board and context, and **not pass a completed script, learner answer, learner identifier or image**. The module explicitly whitelists input fields, rejects common personal-data indicators, does not accept document bytes, and the web-enabled call receives only the four teacher-entered curriculum metadata fields. Question prompts and context go into a separate non-web drafting call with the verified sources. Learner marking happens after criteria preparation through a separate marking path. Provider requests are made with storage disabled where supported.

For exact matches the module reuses JD Science's existing official specification catalogue without changing the worksheet system, downloads the fixed official PDF over HTTPS without following redirects, and includes its content in the criteria request. Additional fixed references use current or clearly versioned official sources. Examples verified 30 December 2026:

- [GCSE English Language, AQA 8700](https://www.aqa.org.uk/files/resources.english.specifications.AQA-8700-SP-2015_PDF/eb2b6cd029547c5409a8f2f31af857a159311acd.pdf)
- [GCSE English Literature, AQA 8702](https://filestore.aqa.org.uk/resources/english/specifications/AQA-8702-SP-2015.PDF)
- [Pearson Functional Skills English Levels 1 and 2](https://qualifications.pearson.com/content/dam/pdf/Functional-skills/English/2019/specification-and-sample-assessments/pearson-edexcel-functional-skills-in-english-spec-l1-l2.pdf)
- [Pearson BTEC Level 3 National Extended Certificate Health and Social Care (2016)](https://qualifications.pearson.com/content/dam/pdf/BTEC-Nationals/Health-and-Social-Care/2016/specification-and-sample-assessments/9781446938003-btec-nat-excert-hsc-ag-spec-iss3c.pdf)
- [Pearson BTEC Level 3 National Extended Certificate Applied Science (2016)](https://qualifications.pearson.com/content/dam/pdf/BTEC-Nationals/Applied-Science/2016/specification-and-sample-assessments/BTEC-L3-Nat-ExtCert-in-Applied-Science-Spec.pdf)
- [Pearson T Level Technical Qualification in Health, first teaching September 2026](https://qualifications.pearson.com/content/dam/pdf/TLevels/health/2026/specification-and-sample-assessment-materials/t-level-health-spec.pdf)

Teachers should confirm the applicable qualification and syllabus version, particularly BTEC legacy vs AAQ and T Level cohorts. Ambiguous FE matches fall back to verified official metadata research or fail closed. A teacher cannot supply a URL to the download stage, and the application does not fetch links invented by a model.

For qualifications without a fixed exact match, a separate prose web search uses known UK awarding-organisation/government domains. It accepts genuine source metadata and citation annotations, not links merely written by a model. When a specific awarding organisation is selected, only that organisation's applicable reference URLs are accepted. The second request has no tools and drafts the actual question criteria from those verified sources; if required extracts, diagrams, task context or precise syllabus scope are absent, it must reject. Each supported question needs a verified source URL, and point marks must add to the teacher's maximum or bands cover the maximum without gaps or overlap.

This is not an independent accuracy evaluation or a substitute for the actual question's official mark scheme. Reference lookup success or model agreement alone is not proof of marking accuracy. Verify teacher approval and review status in the caller before releasing grades.

## Testing

`node --test tests/standalone-reference.test.js` covers exact spec download, official citation metadata, teacher-only search input, additional FE and English references, wrong/unknown boards, unverified sources, invalid point/band allocations and missing criteria. Mocked provider tests do not measure live AI grading quality. No production deployment is required for these local tests.
