-- Security findings (security/* rules) are issues of their own category.
ALTER TYPE "IssueCategory" ADD VALUE IF NOT EXISTS 'SECURITY';
