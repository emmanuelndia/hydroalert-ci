-- CreateEnum
CREATE TYPE "report_type" AS ENUM ('ROUTE_INONDEE', 'CANIVEAU_BOUCHE', 'EBOULEMENT', 'MAISON_MENACEE', 'AUTRE');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('RECU', 'EN_COURS', 'RESOLU', 'REJETE');

-- CreateEnum
CREATE TYPE "sos_status" AS ENUM ('RECUE', 'EN_COURS', 'RESOLUE', 'ANNULEE');

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "zone_id" UUID,
    "type" "report_type" NOT NULL,
    "description" TEXT,
    "position" geometry(Point,4326) NOT NULL,
    "photo_url" VARCHAR(512),
    "status" "report_status" NOT NULL DEFAULT 'RECU',
    "assigned_to_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_confirmations" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sos_requests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "zone_id" UUID,
    "position" geometry(Point,4326) NOT NULL,
    "description" TEXT,
    "status" "sos_status" NOT NULL DEFAULT 'RECUE',
    "assigned_to_user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sos_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reports_status_created_at_idx" ON "reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "reports_zone_id_status_idx" ON "reports"("zone_id", "status");

-- CreateIndex
CREATE INDEX "reports_user_id_created_at_idx" ON "reports"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "reports_position_gist_idx" ON "reports" USING GIST ("position");

-- CreateIndex
CREATE UNIQUE INDEX "report_confirmations_report_id_user_id_key" ON "report_confirmations"("report_id", "user_id");

-- CreateIndex
CREATE INDEX "sos_requests_status_created_at_idx" ON "sos_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "sos_requests_user_id_created_at_idx" ON "sos_requests"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "sos_requests_position_gist_idx" ON "sos_requests" USING GIST ("position");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_confirmations" ADD CONSTRAINT "report_confirmations_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_confirmations" ADD CONSTRAINT "report_confirmations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sos_requests" ADD CONSTRAINT "sos_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sos_requests" ADD CONSTRAINT "sos_requests_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sos_requests" ADD CONSTRAINT "sos_requests_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
