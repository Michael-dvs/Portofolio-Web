-- Migration: 202611300004_raise_private_upload_limit_50mb.sql
-- Purpose: Raise `portfolio-private` Storage bucket file_size_limit from 15 MiB to 50 MiB (52,428,800 bytes).
-- `portfolio-public` remains 10 MiB for optimized delivery derivatives.

update storage.buckets
set file_size_limit = 52428800
where id = 'portfolio-private';
