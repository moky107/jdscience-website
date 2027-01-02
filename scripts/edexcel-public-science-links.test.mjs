import assert from "node:assert/strict";
import { EDEXCEL_SCIENCE_MATHS_RESOURCES as all } from "../src/edexcelScienceMathsResources.js";
import { EDEXCEL_ADDITIONAL_SCIENCE_RESOURCES as added, edexcelScienceQualification, compareEdexcelScienceGroups } from "../src/edexcelAdditionalScienceResources.js";
import { mergeResourceCatalog, resourceOpenHref } from "../src/resourceNormalize.js";

assert.equal(added.length, 740);
assert.equal(new Set(added.map(x => x.file_url_override)).size, added.length);
const originals = all.filter(x => !added.includes(x));
assert.equal(originals.length, 566);
const oldUrls = new Set(originals.map(x => decodeURIComponent(x.file_url_override || "").toLowerCase()));
for (const x of added) {
  const url = new URL(x.file_url_override);
  assert.equal(url.origin, "https://qualifications.pearson.com");
  assert.ok(url.pathname.startsWith("/content/dam/pdf/"));
  assert.ok(url.pathname.toLowerCase().endsWith(".pdf"));
  assert.ok(!/secure|provisional/i.test(url.pathname));
  assert.ok(!oldUrls.has(decodeURIComponent(x.file_url_override).toLowerCase()));
  assert.match(x.series_label, /^(January|June|October|November) 20(1[6-9]|2[0-5])$/);
  assert.ok(["Past Questions", "Mark Schemes"].includes(x.resource_category));
  assert.equal(x.exam_board, "Edexcel");
  assert.equal(resourceOpenHref({ ...x, file_url: x.file_url_override }), x.file_url_override);
  const code = /\(([A-Z0-9]+\/[A-Z0-9]+)\)/.exec(x.title)?.[1];
  assert.ok(code, x.title);
  const counterpart = x.resource_category === "Past Questions" ? "Mark Schemes" : "Past Questions";
  assert.ok(all.some(y => y.subject === x.subject && y.level === x.level && y.series_label === x.series_label && y.resource_category === counterpart && y.title.includes(code)), `missing matching ${counterpart}: ${x.title} ${x.series_label}`);
}
const normalized = mergeResourceCatalog([], all.map((x, idx) => ({...x,id:`static-${idx}`,file_url:x.file_url_override,published:true})));
for (const x of added) {
  const y = normalized.find(y => y.file_url === x.file_url_override);
  assert.ok(y, `library dropped ${x.file_name}`);
  assert.equal(y.subject, x.subject, x.file_name);
  assert.equal(y.resource_category, x.resource_category, x.file_name);
  assert.equal(edexcelScienceQualification(y), edexcelScienceQualification(x));
}
for (const subject of ["Biology", "Chemistry", "Physics"]) {
  for (const q of ["GCSE", "GCSE Combined Science", "International GCSE", "AS Level", "A Level"]) {
    for (const category of ["Past Questions", "Mark Schemes"]) {
      assert.ok(normalized.some(x => x.subject === subject && x.resource_category === category && edexcelScienceQualification(x) === q), `${subject} ${q} ${category}`);
    }
  }
}
assert.deepEqual(
  [{qualification:"AS Level",series:"June 2019"}, {qualification:"A Level",series:"June 2025"}, {qualification:"AS Level",series:"June 2025"}].sort(compareEdexcelScienceGroups).map(x=>x.qualification+":"+x.series),
  ["AS Level:June 2025", "AS Level:June 2019", "A Level:June 2025"]
);
console.log("740 additional Pearson links, public qualification grouping and matched papers pass");
