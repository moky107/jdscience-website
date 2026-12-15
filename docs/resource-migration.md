# Moving published teaching resources to R2

Run scripts/storage-inventory.sql with read access to JDScience storage metadata and its catalogue. Check which bucket accounts for the overage. Do not use this workflow for student records or private submissions.

After Supabase access is restored, check the production R2 download route and JD_RESOURCE_STORAGE=r2. Use a secure Node 24 environment with SUPABASE_SERVICE_ROLE_KEY, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY supplied as server secrets. Never include keys in client builds or logs.

1. Choose one small, published, original worksheet. Avoid edits during the transfer.
2. Run `node scripts/migrate-resource.mjs ID --copy`. Retain the printed original path, URL and checksum privately. The command leaves the site unchanged and checks the R2 copy and anonymous access.
3. Run `node scripts/migrate-resource.mjs ID --switch` for the approved file. This repeats verification before updating the matching catalogue row. Stop if the checksum changed between runs.
4. Download via JDScience and compare SHA-256 with the recorded value. To roll back, restore the recorded storage_path and file_url for that ID after checking the row still points at the migrated key.

Neither command deletes objects. Copies alone do not reduce Supabase usage. Check all remaining references, including unpublished links, and verify backups before any separately authorised cleanup.
