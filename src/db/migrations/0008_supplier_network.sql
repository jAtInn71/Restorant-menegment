CREATE TABLE "supplier_bill_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bill_id" uuid NOT NULL,
	"delivery_line_id" uuid NOT NULL,
	"name" text NOT NULL,
	"hsn_code" text,
	"unit" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"gst_rate" numeric(5, 4) NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"delivery_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"invoice_id" uuid,
	"number" text NOT NULL,
	"issued_on" date NOT NULL,
	"due_on" date,
	"taxable" numeric(10, 2) NOT NULL,
	"cgst" numeric(10, 2) DEFAULT '0' NOT NULL,
	"sgst" numeric(10, 2) DEFAULT '0' NOT NULL,
	"igst" numeric(10, 2) DEFAULT '0' NOT NULL,
	"total" numeric(10, 2) NOT NULL,
	"seller" jsonb NOT NULL,
	"buyer" jsonb NOT NULL,
	"note" text,
	"created_by" uuid,
	"request_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_bills_credit_invoice" CHECK (("supplier_bills"."kind" = 'credit_note') = ("supplier_bills"."invoice_id" IS NOT NULL)),
	CONSTRAINT "supplier_bills_total_positive" CHECK ("supplier_bills"."total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"organization_id" uuid,
	"status" text DEFAULT 'invited' NOT NULL,
	"token_hash" text,
	"expires_at" timestamp with time zone,
	"invited_by" uuid,
	"credit_limit" numeric(10, 2),
	"payment_days" integer DEFAULT 0 NOT NULL,
	"connected_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ended_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_connections_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "supplier_connections_accepted" CHECK ("supplier_connections"."status" = 'invited' OR "supplier_connections"."organization_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "supplier_counters" (
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"period" text NOT NULL,
	"last_number" integer NOT NULL,
	CONSTRAINT "supplier_counters_organization_id_kind_period_pk" PRIMARY KEY("organization_id","kind","period")
);
--> statement-breakpoint
CREATE TABLE "supplier_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'packed' NOT NULL,
	"by_restaurant" boolean DEFAULT false NOT NULL,
	"driver_name" text,
	"driver_phone" text,
	"vehicle" text,
	"note" text,
	"cancel_reason" text,
	"created_by" uuid,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"request_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_delivery_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"delivery_id" uuid NOT NULL,
	"order_line_id" uuid NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"batch" text,
	"expires_on" date,
	"accepted_quantity" numeric(12, 3),
	"rejected_quantity" numeric(12, 3),
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "supplier_delivery_lines_quantity_positive" CHECK ("supplier_delivery_lines"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_invitations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "supplier_organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"legal_name" text,
	"phone" text,
	"email" text NOT NULL,
	"address" text,
	"gstin" text,
	"state_code" text,
	"delivery_areas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"payment_details" text,
	"invoice_prefix" text DEFAULT 'INV' NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspend_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"amount" numeric(10, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"paid_on" date NOT NULL,
	"status" text NOT NULL,
	"recorded_by_side" text NOT NULL,
	"recorded_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversed_by" uuid,
	"reason" text,
	"request_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_payments_amount_positive" CHECK ("supplier_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_private_prices" (
	"connection_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	CONSTRAINT "supplier_private_prices_connection_id_product_id_pk" PRIMARY KEY("connection_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_product_links" (
	"connection_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"unit" text NOT NULL,
	"unit_size" numeric(16, 4) NOT NULL,
	CONSTRAINT "supplier_product_links_connection_id_product_id_pk" PRIMARY KEY("connection_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "supplier_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"category" text,
	"pack" text NOT NULL,
	"size" numeric(16, 4) NOT NULL,
	"unit" text NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"gst_rate" numeric(5, 4) DEFAULT '0' NOT NULL,
	"hsn_code" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_products_size_positive" CHECK ("supplier_products"."size" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_users" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_users_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "purchase_order_lines" DROP CONSTRAINT "purchase_order_lines_quantity_positive";--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "delivery_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "product_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "offered_quantity" numeric(12, 3);--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "offered_price" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "requested_quantity" numeric(12, 3);--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "requested_price" numeric(10, 2);--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "connection_id" uuid;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "supplier_status" text;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "supplier_note" text;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "promised_on" date;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "answered_by" uuid;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "supplier_bill_lines" ADD CONSTRAINT "supplier_bill_lines_bill_id_supplier_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."supplier_bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bill_lines" ADD CONSTRAINT "supplier_bill_lines_delivery_line_id_supplier_delivery_lines_id_fk" FOREIGN KEY ("delivery_line_id") REFERENCES "public"."supplier_delivery_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_delivery_id_supplier_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."supplier_deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_invoice_id_supplier_bills_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."supplier_bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_connections" ADD CONSTRAINT "supplier_connections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_connections" ADD CONSTRAINT "supplier_connections_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_connections" ADD CONSTRAINT "supplier_connections_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_connections" ADD CONSTRAINT "supplier_connections_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_counters" ADD CONSTRAINT "supplier_counters_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_deliveries" ADD CONSTRAINT "supplier_deliveries_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_deliveries" ADD CONSTRAINT "supplier_deliveries_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_deliveries" ADD CONSTRAINT "supplier_deliveries_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_deliveries" ADD CONSTRAINT "supplier_deliveries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_delivery_lines" ADD CONSTRAINT "supplier_delivery_lines_delivery_id_supplier_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."supplier_deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_delivery_lines" ADD CONSTRAINT "supplier_delivery_lines_order_line_id_purchase_order_lines_id_fk" FOREIGN KEY ("order_line_id") REFERENCES "public"."purchase_order_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invitations" ADD CONSTRAINT "supplier_invitations_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invitations" ADD CONSTRAINT "supplier_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_reversed_by_users_id_fk" FOREIGN KEY ("reversed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_private_prices" ADD CONSTRAINT "supplier_private_prices_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_private_prices" ADD CONSTRAINT "supplier_private_prices_product_id_supplier_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."supplier_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_product_links" ADD CONSTRAINT "supplier_product_links_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_product_links" ADD CONSTRAINT "supplier_product_links_product_id_supplier_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."supplier_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_product_links" ADD CONSTRAINT "supplier_product_links_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_users" ADD CONSTRAINT "supplier_users_organization_id_supplier_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."supplier_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_users" ADD CONSTRAINT "supplier_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_supplier_bill_lines_bill" ON "supplier_bill_lines" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_bill_lines_delivery_line" ON "supplier_bill_lines" USING btree ("delivery_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_bills_number_unique" ON "supplier_bills" USING btree ("organization_id","kind","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_bills_request_unique" ON "supplier_bills" USING btree ("organization_id","request_key");--> statement-breakpoint
CREATE INDEX "idx_supplier_bills_connection" ON "supplier_bills" USING btree ("connection_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_supplier_bills_delivery" ON "supplier_bills" USING btree ("delivery_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_connections_one_open" ON "supplier_connections" USING btree ("supplier_id") WHERE "supplier_connections"."status" <> 'ended';--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_connections_one_active" ON "supplier_connections" USING btree ("tenant_id","organization_id") WHERE "supplier_connections"."status" = 'active';--> statement-breakpoint
CREATE INDEX "idx_supplier_connections_organization" ON "supplier_connections" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_deliveries_number_unique" ON "supplier_deliveries" USING btree ("organization_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_deliveries_request_unique" ON "supplier_deliveries" USING btree ("organization_id","request_key");--> statement-breakpoint
CREATE INDEX "idx_supplier_deliveries_order" ON "supplier_deliveries" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_deliveries_connection" ON "supplier_deliveries" USING btree ("connection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_delivery_lines_order_line_unique" ON "supplier_delivery_lines" USING btree ("delivery_id","order_line_id");--> statement-breakpoint
CREATE INDEX "idx_supplier_invitations_organization" ON "supplier_invitations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payments_request_unique" ON "supplier_payments" USING btree ("connection_id","request_key");--> statement-breakpoint
CREATE INDEX "idx_supplier_payments_connection" ON "supplier_payments" USING btree ("connection_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_product_links_material_unique" ON "supplier_product_links" USING btree ("connection_id","material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_products_code_unique" ON "supplier_products" USING btree ("organization_id",lower("code"));--> statement-breakpoint
CREATE INDEX "idx_supplier_products_organization" ON "supplier_products" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "idx_supplier_users_user" ON "supplier_users" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_delivery_id_supplier_deliveries_id_fk" FOREIGN KEY ("delivery_id") REFERENCES "public"."supplier_deliveries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_product_id_supplier_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."supplier_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_connection_id_supplier_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."supplier_connections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_answered_by_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goods_receipts_delivery_once" ON "goods_receipts" USING btree ("delivery_id") WHERE "goods_receipts"."reversed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_purchase_orders_connection" ON "purchase_orders" USING btree ("connection_id","sent_at");--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_quantity_positive" CHECK ("purchase_order_lines"."quantity" >= 0);--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_status" CHECK (("purchase_orders"."connection_id" IS NULL) = ("purchase_orders"."supplier_status" IS NULL));