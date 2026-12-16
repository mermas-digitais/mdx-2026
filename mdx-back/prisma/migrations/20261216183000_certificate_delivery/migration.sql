ALTER TABLE "certificates" ALTER COLUMN "registration_id" DROP NOT NULL;

ALTER TABLE "certificates" ADD COLUMN "team_id" UUID;
ALTER TABLE "certificates" ADD COLUMN "recipient_email" TEXT NOT NULL DEFAULT '';
ALTER TABLE "certificates" ADD COLUMN "sent_at" TIMESTAMP(3);
ALTER TABLE "certificates" ADD COLUMN "last_error" TEXT;

CREATE UNIQUE INDEX "certificates_team_id_key" ON "certificates"("team_id");

ALTER TABLE "certificates" ADD CONSTRAINT "certificates_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "robotics_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "certificates" ADD CONSTRAINT "certificates_owner_chk" CHECK (
  ("registration_id" IS NOT NULL AND "team_id" IS NULL)
  OR ("registration_id" IS NULL AND "team_id" IS NOT NULL)
);
