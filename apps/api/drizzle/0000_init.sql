CREATE SEQUENCE "public"."tournament_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "ballot_cards" (
	"tournament_id" bigint NOT NULL,
	"voter_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"position" integer NOT NULL,
	"vote" text,
	"assigned_at" timestamp with time zone NOT NULL,
	"voted_at" timestamp with time zone,
	CONSTRAINT "ballot_cards_voter_id_entry_id_pk" PRIMARY KEY("voter_id","entry_id")
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"media_type" text NOT NULL,
	"accent" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"tournament_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"proof" jsonb,
	"tx_hash" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_tournament_id_user_id_kind_pk" PRIMARY KEY("tournament_id","user_id","kind")
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"id" text PRIMARY KEY NOT NULL,
	"tournament_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"number" integer NOT NULL,
	"title" text,
	"tags" jsonb,
	"media_type" text,
	"media_url" text,
	"media_key" text,
	"poster_url" text,
	"submitted_at" timestamp with time zone,
	"disqualified" boolean DEFAULT false NOT NULL,
	"disqualified_reason" text,
	"impressions" integer DEFAULT 0 NOT NULL,
	"rank" integer,
	"yes" integer,
	"no" integer,
	"score" double precision,
	"prize" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "templates" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"slots" integer NOT NULL,
	"entry_fee_usd" integer NOT NULL,
	"themes" jsonb NOT NULL,
	"theme_cursor" integer DEFAULT 0 NOT NULL,
	"submission_hours" integer NOT NULL,
	"voting_hours" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" bigint PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"theme" text NOT NULL,
	"description" text,
	"category_id" text NOT NULL,
	"template_id" text,
	"origin" text NOT NULL,
	"slots" integer NOT NULL,
	"entry_fee_usd" integer NOT NULL,
	"status" text NOT NULL,
	"entries_count" integer DEFAULT 0 NOT NULL,
	"cover_url" text,
	"registration_deadline" timestamp with time zone,
	"submission_hours" integer NOT NULL,
	"voting_hours" integer NOT NULL,
	"filled_at" timestamp with time zone,
	"submission_ends_at" timestamp with time zone,
	"voting_ends_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"payout_root" text,
	"settle_tx_hash" text,
	"cancel_tx_hash" text,
	"chain_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"handle" text,
	"display_name" text,
	"bio" text,
	"avatar_url" text,
	"avatar_key" text,
	"role" text DEFAULT 'user' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_address_unique" UNIQUE("address"),
	CONSTRAINT "users_handle_unique" UNIQUE("handle")
);
--> statement-breakpoint
ALTER TABLE "ballot_cards" ADD CONSTRAINT "ballot_cards_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ballot_cards" ADD CONSTRAINT "ballot_cards_voter_id_users_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ballot_cards" ADD CONSTRAINT "ballot_cards_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "templates" ADD CONSTRAINT "templates_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ballot_cards_voter_idx" ON "ballot_cards" USING btree ("tournament_id","voter_id","position");--> statement-breakpoint
CREATE INDEX "claims_user_idx" ON "claims" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entries_owner_number_idx" ON "entries" USING btree ("tournament_id","user_id","number");--> statement-breakpoint
CREATE INDEX "entries_tournament_idx" ON "entries" USING btree ("tournament_id","impressions");--> statement-breakpoint
CREATE INDEX "entries_user_idx" ON "entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tournaments_status_idx" ON "tournaments" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "tournaments_open_template_idx" ON "tournaments" USING btree ("template_id") WHERE "tournaments"."status" = 'open' and "tournaments"."template_id" is not null;