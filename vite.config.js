import {sign as signJD, uploaded as uploadedJD} from './api/_lib/r2Resources.js';
import {randomUUID as uuidJD} from 'node:crypto';
async function verifyJD(){
 if(process.env.VERCEL_ENV !== 'preview'||process.env.VERCEL_GIT_COMMIT_REF !== 'r2-resource-storage')throw Error('R2 test requires the dedicated preview');
 if(process.env.JD_RESOURCE_STORAGE!=='r2')throw Error('R2 mode missing');
 const key='worksheets/system/verification/'+uuidJD()+'.txt';
 const body='JD Science private R2 connectivity check';
 const origin='https://www.jdscience.co.uk';
 const {R2_ACCOUNT_ID:account,R2_ACCESS_KEY_ID:access,R2_SECRET_ACCESS_KEY:secret}=process.env;
 const clean=v=>String(v||'').trim().replace(/^["']|["']$/g,'').trim();
 const id=clean(access),sk=clean(secret);
 const isID=v=>/^[a-f0-9]{32}$/i.test(v),isSecret=v=>/^[a-f0-9]{64}$/i.test(v);
 if(!isID(id)||!isSecret(sk)||id===account){
 const classify=v=>v===account?'account ID':isID(v)?'ID format':isSecret(v)?'secret format':!v?'empty':'other format';
 throw Error('JD R2 field check: access = '+classify(id)+', secret = '+classify(sk));
 }
 process.env.R2_SECRET_ACCESS_KEY=sk;
 process.env.R2_ACCESS_KEY_ID=id;
 let step='configuration';
 try {
 const put=signJD('PUT',key);
 step='preflight';
 const pre=await fetch(put,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'content-type'}});
 if(!pre.ok||pre.headers.get('access-control-allow-origin')!==origin)throw Error();
 step='upload';
 const write=await fetch(put,{method:'PUT',headers:{Origin:origin,'Content-Type':'text/plain'},body});
 if(!write.ok){step+=' '+write.status; const bodyText=await write.text();const code=bodyText.match(/<Code>([A-Za-z]+)<\/Code>/)?.[1];if(['AccessDenied','InvalidAccessKeyId','SignatureDoesNotMatch','InvalidArgument','InvalidRequest','AuthorizationHeaderMalformed','RequestTimeTooSkewed','Unauthorized','NoSuchBucket'].includes(code))step+=' '+code;throw Error()}
 step='size check';
 if(!await uploadedJD(key,body.length))throw Error();
 step='read back';
 const read=await fetch(signJD('GET',key));
 if(!read.ok||await read.text()!==body)throw Error();
 step='unsigned check';
 const anon=await fetch(put.split('?')[0]);
 if(![400,401,403,404].includes(anon.status))throw Error();
 console.log('JD R2 verification passed');
 }catch{throw Error('JD R2 verification stopped at '+step)}
}
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import {
  parseDateRange,
  sanitizeAnalyticsEvent,
} from "./api/_lib/analytics.js";
import { aggregateAnalyticsDashboard } from "./api/_lib/analyticsAggregate.js";

function servePublicHtml(url, relativeFile) {
  const file = path.resolve(relativeFile);
  return {
    name: `serve-${url.replace(/\W+/g, "-")}`,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathName = decodeURIComponent((req.url || "").split("?")[0]);
        if (pathName !== url && pathName !== `${url}/`) return next();
        if (!fs.existsSync(file)) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(fs.readFileSync(file));
      });
    },
  };
}

function servePublicDirectoryIndex() {
  const publicDir = path.resolve("public");
  return {
    name: "serve-public-directory-index",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathName = decodeURIComponent((req.url || "").split("?")[0]);
        if (!pathName.startsWith("/resources/") && !pathName.startsWith("/worksheets/")) return next();
        if (path.extname(pathName)) return next();
        const relative = `${pathName.replace(/\/+$/, "")}/index.html`;
        const file = path.resolve(publicDir, `.${relative}`);
        if (!file.startsWith(publicDir + path.sep) || !fs.existsSync(file)) return next();
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(fs.readFileSync(file));
      });
    },
  };
}

const localEvents = [];

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function localAnalyticsApi() {
  return {
    name: "local-analytics-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = (req.url || "").split("?")[0];
        if (req.method === "POST" && url === "/api/analytics-event") {
          const body = await readJsonBody(req);
          const events = Array.isArray(body.events) ? body.events : [body];
          for (const event of events) {
            const result = sanitizeAnalyticsEvent(event, { userAgent: req.headers["user-agent"] || "" });
            if (result.ok) {
              localEvents.push({ ...result.row, created_at: new Date().toISOString(), id: crypto.randomUUID() });
            }
          }
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method === "POST" && url === "/api/admin-analytics") {
          const body = await readJsonBody(req);
          if (!body.password) {
            res.statusCode = 401;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Incorrect password." }));
            return;
          }
          const range = parseDateRange({
            range: body.range || "last_30_days",
            start: body.start,
            end: body.end,
          });
          const seed = localEvents.length ? localEvents : [
            {
              id: "1",
              event_name: "page_view",
              anonymous_visitor_id: "v1",
              session_id: "s1",
              page_path: "/",
              source: "Google organic search",
              medium: "organic",
              created_at: new Date(Date.now() - 2 * 86400000).toISOString(),
              is_admin: false,
              metadata: {},
            },
            {
              id: "2",
              event_name: "page_view",
              anonymous_visitor_id: "v2",
              session_id: "s2",
              page_path: "/shop/my-chemistry-companion",
              source: "Facebook",
              medium: "social",
              campaign: "companion-launch",
              created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
              is_admin: false,
              metadata: {},
            },
            {
              id: "3",
              event_name: "product_view",
              anonymous_visitor_id: "v2",
              session_id: "s2",
              page_path: "/shop/my-chemistry-companion",
              product_id: "503d4625-94df-4d80-b6d0-7c06cebdf693",
              source: "Facebook",
              created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
              is_admin: false,
              metadata: { title: "My Chemistry Companion", product_slug: "my-chemistry-companion" },
            },
            {
              id: "4",
              event_name: "amazon_book_click",
              anonymous_visitor_id: "v2",
              session_id: "s2",
              page_path: "/shop/my-chemistry-companion",
              product_id: "503d4625-94df-4d80-b6d0-7c06cebdf693",
              source: "Facebook",
              device_category: "mobile",
              created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
              is_admin: false,
              metadata: { is_chemistry_companion: true, product_slug: "my-chemistry-companion" },
            },
            {
              id: "5",
              event_name: "resource_download",
              anonymous_visitor_id: "v1",
              session_id: "s1",
              page_path: "/papers",
              resource_id: "gcse-chem-notes",
              source: "Google organic search",
              created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
              is_admin: false,
              metadata: { title: "GCSE Chemistry Revision Notes", level: "GCSE/IGCSE", subject: "Chemistry", resource_type: "Revision Notes" },
            },
            {
              id: "6",
              event_name: "resource_view",
              anonymous_visitor_id: "v1",
              session_id: "s1",
              page_path: "/papers",
              resource_id: "gcse-chem-notes",
              source: "Google organic search",
              created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
              is_admin: false,
              metadata: { title: "GCSE Chemistry Revision Notes", level: "GCSE/IGCSE", subject: "Chemistry", resource_type: "Revision Notes" },
            },
            {
              id: "7",
              event_name: "add_to_cart",
              anonymous_visitor_id: "v2",
              session_id: "s2",
              page_path: "/shop",
              product_id: "p2",
              source: "Facebook",
              created_at: new Date(Date.now() - 1 * 86400000).toISOString(),
              is_admin: false,
              metadata: { title: "BTEC Unit 1 Worksheet Pack" },
            },
            {
              id: "8",
              event_name: "tutor_profile_view",
              anonymous_visitor_id: "v3",
              session_id: "s3",
              page_path: "/tutors",
              tutor_id: "joseph-danso",
              source: "Direct",
              created_at: new Date(Date.now() - 4 * 86400000).toISOString(),
              is_admin: false,
              metadata: { tutor_name: "Joseph Danso" },
            },
          ];
          const dashboard = aggregateAnalyticsDashboard({
            events: seed,
            range,
            shopOrders: [],
            shopProducts: [
              { id: "503d4625-94df-4d80-b6d0-7c06cebdf693", title: "My Chemistry Companion", product_type: "Revision Notes" },
              { id: "p2", title: "BTEC Unit 1 Worksheet Pack", product_type: "Worksheet" },
            ],
            bookings: [
              { id: "b1", subject: "Chemistry", level: "GCSE/IGCSE", status: "confirmed", created_at: new Date(Date.now() - 2 * 86400000).toISOString() },
            ],
            searchConsoleConnected: false,
          });
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, dashboard }));
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [
    servePublicDirectoryIndex(),
    servePublicHtml("/terms", "public/terms/index.html"),
    servePublicHtml("/about", "public/about/index.html"),
    localAnalyticsApi(),
    {name:"jd-check",apply:"build",buildStart:verifyJD},
    react(),
  ],
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  server: { host: true },
  preview: { host: true },
});
