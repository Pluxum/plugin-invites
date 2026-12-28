CREATE SCHEMA IF NOT EXISTS "plugin_invites";
--> statement-breakpoint
CREATE TABLE "plugin_invites"."invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"created_by" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "invites_code_idx" ON "plugin_invites"."invites" ("code");
--> statement-breakpoint
CREATE INDEX "invites_created_by_idx" ON "plugin_invites"."invites" ("created_by", "created_at" DESC);
--> statement-breakpoint
CREATE TABLE "plugin_invites"."invite_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invite_id" uuid NOT NULL REFERENCES "plugin_invites"."invites"("id") ON DELETE CASCADE,
	"user_id" text NOT NULL,
	"redeemed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "invite_redemptions_user_idx" ON "plugin_invites"."invite_redemptions" ("user_id");
--> statement-breakpoint
CREATE INDEX "invite_redemptions_invite_idx" ON "plugin_invites"."invite_redemptions" ("invite_id", "redeemed_at" DESC);
