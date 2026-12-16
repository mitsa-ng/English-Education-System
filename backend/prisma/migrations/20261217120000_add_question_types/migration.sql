-- AlterEnum
ALTER TYPE "AssignmentType" ADD VALUE 'MULTIPLE_CHOICE';
ALTER TYPE "AssignmentType" ADD VALUE 'SEMANTIC';
ALTER TYPE "AssignmentType" ADD VALUE 'PRAGMATIC';
ALTER TYPE "AssignmentType" ADD VALUE 'READING';

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN "questions" JSONB;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN "answers" JSONB;
