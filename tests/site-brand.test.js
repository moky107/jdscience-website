import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {brandStaticHtml} from "../scripts/seo/site-brand.mjs";

test("every public resource, worksheet and information page receives the original logo once",()=>{
 let pages=0,printable=0;
 const visit=directory=>{
   for(const e of fs.readdirSync(directory,{withFileTypes:true})){
     const file=path.join(directory,e.name);
     if(e.isDirectory()){visit(file);continue;}
     if(!e.isFile()||!e.name.endsWith(".html"))continue;
     const raw=fs.readFileSync(file,"utf8"),updated=brandStaticHtml(raw);
     assert.match(updated,/class="jds-brand"/,file);
     assert.match(updated,/src="\/jdscience-logo\.webp"/,file);
     assert.match(updated,/href="\/jdscience-brand\.css"/,file);
     assert.equal((updated.match(/class="jds-brand"/g)||[]).length,1,file);
     assert.equal(brandStaticHtml(updated),updated,file);
     if(raw.includes('<div class="brand">')&&raw.includes('<div class="logo">')){
       assert.match(updated,/class="jds-worksheet-logo"/,file);printable++;
     }else assert.match(updated,/class="jds-static-header"/,file);
     // All original content, metadata and links remain intact.
     assert.equal(updated.replace(/  <link rel="stylesheet" href="\/jdscience-brand\.css" \/>\n/,"")
       .replace(/\n  <div class="jds-static-header".*?<\/div><\/div>/,"")
       .replace(/<div class="jds-worksheet-logo".*?<\/div>/,""),raw,file);
     pages++;
   }
 };
 for(const section of ["about","terms","tutors","resources","worksheets"])visit(path.join("public",section));
 assert.ok(pages>1000);assert.ok(printable>600);
 console.log(pages+" public pages; "+printable+" printable documents preserve existing print content.");
});
