-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AssignmentType" ADD VALUE 'LISTENING';
ALTER TYPE "AssignmentType" ADD VALUE 'EXAM';

-- AlterEnum
ALTER TYPE "SubmissionStatus" ADD VALUE 'IN_PROGRESS';

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "durationMinutes" INTEGER,
ADD COLUMN     "extraMinutes" JSONB,
ADD COLUMN     "opensAt" TIMESTAMP(3),
ADD COLUMN     "shuffleQuestions" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "leaveCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "startedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AssignmentGroup" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "AssignmentGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssignmentGroupMember" (
    "assignmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,

    CONSTRAINT "AssignmentGroupMember_pkey" PRIMARY KEY ("assignmentId","studentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssignmentGroup_assignmentId_name_key" ON "AssignmentGroup"("assignmentId", "name");

-- CreateIndex
CREATE INDEX "AssignmentGroupMember_groupId_idx" ON "AssignmentGroupMember"("groupId");

-- CreateIndex
CREATE INDEX "AssignmentGroupMember_studentId_idx" ON "AssignmentGroupMember"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_groupId_key" ON "Submission"("groupId");

-- AddForeignKey
ALTER TABLE "AssignmentGroup" ADD CONSTRAINT "AssignmentGroup_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentGroupMember" ADD CONSTRAINT "AssignmentGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "AssignmentGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentGroupMember" ADD CONSTRAINT "AssignmentGroupMember_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "AssignmentGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

