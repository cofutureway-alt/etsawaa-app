# Production DB evidence index

Read-only excerpts from `prod-schema.sql`; `S:n` identifies the original snapshot line. This index contains no row data. Table definitions include CHECKs and enum-compatible value domains. Authentication, permission, ownership and payload-validation lines are included for every function; consult the original snapshot for complete control flow.

## public.ad_packages

```sql
S:254 CREATE TABLE public.ad_packages (
S:255     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:256     name_ar text NOT NULL,
S:257     name_en text NOT NULL,
S:258     placement text,
S:259     duration_days integer NOT NULL,
S:260     price_piastres integer NOT NULL,
S:261     discount_percent integer DEFAULT 0 NOT NULL,
S:262     discount_ends_at timestamp with time zone,
S:263     visibility text DEFAULT 'vendors'::text NOT NULL,
S:264     slots integer DEFAULT 1 NOT NULL,
S:265     is_active boolean DEFAULT true NOT NULL,
S:266     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:267     desc_ar text DEFAULT ''::text NOT NULL,
S:268     desc_en text DEFAULT ''::text NOT NULL,
S:269     items jsonb DEFAULT '[]'::jsonb NOT NULL,
S:270     pricing_model text DEFAULT 'fixed'::text NOT NULL,
S:271     impressions_included integer,
S:272     sort integer DEFAULT 0 NOT NULL,
S:273     is_featured boolean DEFAULT false NOT NULL,
S:274     CONSTRAINT ad_packages_discount_percent_check CHECK (((discount_percent >= 0) AND (discount_percent <= 90))),
S:275     CONSTRAINT ad_packages_duration_days_check CHECK ((duration_days > 0)),
S:276     CONSTRAINT ad_packages_price_piastres_check CHECK ((price_piastres >= 0)),
S:277     CONSTRAINT ad_packages_pricing_model_check CHECK ((pricing_model = ANY (ARRAY['fixed'::text, 'cpm'::text, 'cpc'::text]))),
S:278     CONSTRAINT ad_packages_slots_check CHECK ((slots > 0)),
S:279     CONSTRAINT ad_packages_visibility_check CHECK ((visibility = ANY (ARRAY['vendors'::text, 'admins'::text, 'rewards'::text])))
S:280 );
S:25422 GRANT ALL ON TABLE public.ad_packages TO authenticated;
S:25423 GRANT ALL ON TABLE public.ad_packages TO service_role;
S:25424 GRANT SELECT ON TABLE public.ad_packages TO anon;
S:23211 CREATE POLICY ad_packages_admin_all ON public.ad_packages TO authenticated USING (( SELECT public.has_permission('ads.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('ads.manage'::text) AS has_permission));
S:23218 CREATE POLICY ad_packages_read ON public.ad_packages FOR SELECT TO authenticated USING ((is_active AND (visibility <> 'rewards'::text)));
S:23205 ALTER TABLE public.ad_packages ENABLE ROW LEVEL SECURITY;
```

## public.ad_orders

```sql
S:3721 CREATE TABLE public.ad_orders (
S:3722     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:3723     number text NOT NULL,
S:3724     attempt_key uuid NOT NULL,
S:3725     vendor_id uuid NOT NULL,
S:3726     package_id uuid,
S:3727     package_snapshot jsonb NOT NULL,
S:3728     assignments jsonb DEFAULT '[]'::jsonb NOT NULL,
S:3729     amount_piastres integer NOT NULL,
S:3730     payment_method text NOT NULL,
S:3731     payment_mode text DEFAULT 'live'::text NOT NULL,
S:3732     payment_status text DEFAULT 'unpaid'::text NOT NULL,
S:3733     kashier_session_id text,
S:3734     status text DEFAULT 'pending_payment'::text NOT NULL,
S:3735     notes text DEFAULT ''::text NOT NULL,
S:3736     created_by uuid,
S:3737     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:3738     paid_at timestamp with time zone,
S:3739     decided_by uuid,
S:3740     decided_at timestamp with time zone,
S:3741     reject_reason text,
S:3742     refund_method text,
S:3743     refunded_at timestamp with time zone,
S:3744     starts_at timestamp with time zone,
S:3745     ends_at timestamp with time zone,
S:3746     CONSTRAINT ad_orders_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:3747     CONSTRAINT ad_orders_payment_method_check CHECK ((payment_method = ANY (ARRAY['card'::text, 'wallet'::text]))),
S:3748     CONSTRAINT ad_orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'paid'::text, 'refunded'::text]))),
S:3749     CONSTRAINT ad_orders_refund_method_check CHECK (((refund_method IS NULL) OR (refund_method = ANY (ARRAY['wallet'::text, 'withdrawal'::text])))),
S:3750     CONSTRAINT ad_orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'in_review'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
S:3751 );
S:26178 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_orders TO anon;
S:26179 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_orders TO authenticated;
S:26180 GRANT ALL ON TABLE public.ad_orders TO service_role;
S:23198 CREATE POLICY ad_orders_read ON public.ad_orders FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR ( SELECT public.is_admin() AS is_admin) OR ( SELECT public.has_permission('ads.manage'::text) AS has_permission)));
S:23192 ALTER TABLE public.ad_orders ENABLE ROW LEVEL SECURITY;
```

## public.profiles

```sql
S:4238 CREATE TABLE public.profiles (
S:4239     id uuid NOT NULL,
S:4240     email text,
S:4241     full_name text DEFAULT ''::text NOT NULL,
S:4242     phone text,
S:4243     avatar_url text,
S:4244     locale text DEFAULT 'ar'::text NOT NULL,
S:4245     role text DEFAULT 'customer'::text NOT NULL,
S:4246     status text DEFAULT 'active'::text NOT NULL,
S:4247     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:4248     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:4249     phone_alternate text,
S:4250     staff_role text,
S:4251     banner_url text,
S:4252     phone_verified_at timestamp with time zone,
S:4253     CONSTRAINT profiles_locale_check CHECK ((locale = ANY (ARRAY['ar'::text, 'en'::text]))),
S:4254     CONSTRAINT profiles_phone_alternate_e164_check CHECK (((phone_alternate IS NULL) OR (phone_alternate ~ '^\+[0-9]{10,15}$'::text))),
S:4255     CONSTRAINT profiles_phone_e164_check CHECK (((phone IS NULL) OR (phone ~ '^\+[0-9]{10,15}$'::text))),
S:4256     CONSTRAINT profiles_status_check CHECK ((status = ANY (ARRAY['active'::text, 'blocked'::text])))
S:4257 );
S:26311 GRANT ALL ON TABLE public.profiles TO service_role;
S:26312 GRANT SELECT ON TABLE public.profiles TO authenticated;
S:26319 GRANT UPDATE(full_name) ON TABLE public.profiles TO authenticated;
S:26326 GRANT UPDATE(phone) ON TABLE public.profiles TO authenticated;
S:26333 GRANT UPDATE(avatar_url) ON TABLE public.profiles TO authenticated;
S:26340 GRANT UPDATE(locale) ON TABLE public.profiles TO authenticated;
S:26347 GRANT UPDATE(phone_alternate) ON TABLE public.profiles TO authenticated;
S:26354 GRANT UPDATE(banner_url) ON TABLE public.profiles TO authenticated;
S:24414 CREATE POLICY profiles_select_admin ON public.profiles FOR SELECT TO authenticated USING ((( SELECT public.has_permission('users.view'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission)));
S:24421 CREATE POLICY profiles_select_own ON public.profiles FOR SELECT TO authenticated USING ((id = auth.uid()));
S:24428 CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated USING ((id = auth.uid())) WITH CHECK (((id = auth.uid()) AND (role = public.current_role_slug())));
S:24408 ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
```

## public.packaging_orders

```sql
S:7136 CREATE TABLE public.packaging_orders (
S:7137     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:7138     number text NOT NULL,
S:7139     attempt_key uuid NOT NULL,
S:7140     vendor_id uuid NOT NULL,
S:7141     created_by uuid,
S:7142     status text NOT NULL,
S:7143     payment_plan text NOT NULL,
S:7144     payment_method text NOT NULL,
S:7145     payment_status text NOT NULL,
S:7146     subtotal_piastres integer NOT NULL,
S:7147     shipping_fee_piastres integer DEFAULT 0 NOT NULL,
S:7148     total_piastres integer NOT NULL,
S:7149     deposit_piastres integer DEFAULT 0 NOT NULL,
S:7150     paid_piastres integer DEFAULT 0 NOT NULL,
S:7151     refunded_piastres integer DEFAULT 0 NOT NULL,
S:7152     ship_name text DEFAULT ''::text NOT NULL,
S:7153     ship_phone text,
S:7154     ship_address text DEFAULT ''::text NOT NULL,
S:7155     governorate_id smallint,
S:7156     area_id bigint,
S:7157     carrier text,
S:7158     tracking_number text,
S:7159     notes text DEFAULT ''::text NOT NULL,
S:7160     cancel_reason text,
S:7161     confirmed_at timestamp with time zone,
S:7162     shipped_at timestamp with time zone,
S:7163     delivered_at timestamp with time zone,
S:7164     cancelled_at timestamp with time zone,
S:7165     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:7166     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:7167     payment_mode text DEFAULT 'live'::text NOT NULL,
S:7168     kashier_session_id text,
S:7169     CONSTRAINT packaging_orders_deposit_piastres_check CHECK ((deposit_piastres >= 0)),
S:7170     CONSTRAINT packaging_orders_paid_piastres_check CHECK ((paid_piastres >= 0)),
S:7171     CONSTRAINT packaging_orders_payment_method_check CHECK ((payment_method = ANY (ARRAY['card'::text, 'cod'::text, 'deferred'::text]))),
S:7172     CONSTRAINT packaging_orders_payment_mode_check CHECK ((payment_mode = ANY (ARRAY['live'::text, 'test'::text]))),
S:7173     CONSTRAINT packaging_orders_payment_plan_check CHECK ((payment_plan = ANY (ARRAY['full'::text, 'split'::text]))),
S:7174     CONSTRAINT packaging_orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'deposit_paid'::text, 'paid'::text, 'cod_pending'::text, 'deferred'::text, 'refunded'::text, 'partially_refunded'::text]))),
S:7175     CONSTRAINT packaging_orders_refunded_piastres_check CHECK ((refunded_piastres >= 0)),
S:7176     CONSTRAINT packaging_orders_shipping_fee_piastres_check CHECK ((shipping_fee_piastres >= 0)),
S:7177     CONSTRAINT packaging_orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'confirmed'::text, 'processing'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text]))),
S:7178     CONSTRAINT packaging_orders_subtotal_piastres_check CHECK ((subtotal_piastres > 0)),
S:7179     CONSTRAINT packaging_orders_total_piastres_check CHECK ((total_piastres > 0)),
S:7180     CONSTRAINT packaging_split_card CHECK (((payment_plan = 'full'::text) OR (payment_method = 'card'::text))),
S:7181     CONSTRAINT packaging_total_consistent CHECK ((total_piastres = (subtotal_piastres + shipping_fee_piastres)))
S:7182 );
S:26950 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_orders TO anon;
S:26951 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_orders TO authenticated;
S:26952 GRANT ALL ON TABLE public.packaging_orders TO service_role;
S:24181 CREATE POLICY packaging_orders_read ON public.packaging_orders FOR SELECT USING ((( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id())));
S:24175 ALTER TABLE public.packaging_orders ENABLE ROW LEVEL SECURITY;
```

## public.ad_campaigns

```sql
S:8220 CREATE TABLE public.ad_campaigns (
S:8221     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8222     package_id uuid,
S:8223     vendor_id uuid NOT NULL,
S:8224     product_id uuid,
S:8225     source text DEFAULT 'paid'::text NOT NULL,
S:8226     status text DEFAULT 'active'::text NOT NULL,
S:8227     started_at timestamp with time zone DEFAULT now() NOT NULL,
S:8228     ends_at timestamp with time zone NOT NULL,
S:8229     impressions integer DEFAULT 0 NOT NULL,
S:8230     clicks integer DEFAULT 0 NOT NULL,
S:8231     granted_by uuid,
S:8232     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8233     order_id uuid,
S:8234     placement text,
S:8235     section text,
S:8236     spot text,
S:8237     category_id uuid,
S:8238     template text,
S:8239     image_path text,
S:8240     link_url text,
S:8241     "position" integer DEFAULT 0 NOT NULL,
S:8242     impressions_limit integer,
S:8243     banner_id uuid,
S:8244     CONSTRAINT ad_campaigns_clicks_check CHECK ((clicks >= 0)),
S:8245     CONSTRAINT ad_campaigns_impressions_check CHECK ((impressions >= 0)),
S:8246     CONSTRAINT ad_campaigns_source_check CHECK ((source = ANY (ARRAY['paid'::text, 'admin_grant'::text, 'level_reward'::text]))),
S:8247     CONSTRAINT ad_campaigns_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expired'::text, 'cancelled'::text])))
S:8248 );
S:27237 GRANT ALL ON TABLE public.ad_campaigns TO authenticated;
S:27238 GRANT ALL ON TABLE public.ad_campaigns TO service_role;
S:23148 CREATE POLICY ad_campaigns_admin_all ON public.ad_campaigns TO authenticated USING (( SELECT public.has_permission('ads.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('ads.manage'::text) AS has_permission));
S:23155 CREATE POLICY ad_campaigns_own_read ON public.ad_campaigns FOR SELECT TO authenticated USING ((vendor_id = public.own_vendor_id()));
S:23142 ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;
```

## public.attribute_options

```sql
S:8262 CREATE TABLE public.attribute_options (
S:8263     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8264     attribute_id uuid NOT NULL,
S:8265     code text NOT NULL,
S:8266     label_ar text NOT NULL,
S:8267     label_en text NOT NULL,
S:8268     color_hex text,
S:8269     image_path text,
S:8270     sort integer DEFAULT 0 NOT NULL,
S:8271     deleted_at timestamp with time zone,
S:8272     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8273     size_type_id uuid,
S:8274     is_custom boolean DEFAULT false NOT NULL,
S:8275     created_by uuid,
S:8276     CONSTRAINT attribute_options_code_check CHECK ((code ~ '^[a-z0-9_]{2,40}$'::text)),
S:8277     CONSTRAINT attribute_options_color_hex_check CHECK (((color_hex IS NULL) OR (color_hex ~ '^#[0-9a-fA-F]{6}$'::text)))
S:8278 );
S:27245 GRANT ALL ON TABLE public.attribute_options TO service_role;
S:27246 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attribute_options TO authenticated;
S:27247 GRANT SELECT ON TABLE public.attribute_options TO anon;
S:23318 CREATE POLICY attribute_options_read ON public.attribute_options FOR SELECT TO authenticated USING (((deleted_at IS NULL) OR ( SELECT public.has_catalog('attributes'::text) AS has_catalog)));
S:23325 CREATE POLICY attribute_options_read_anon ON public.attribute_options FOR SELECT TO anon USING ((deleted_at IS NULL));
S:23332 CREATE POLICY attribute_options_write_admin ON public.attribute_options TO authenticated USING (( SELECT public.has_catalog('attributes'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('attributes'::text) AS has_catalog));
S:23312 ALTER TABLE public.attribute_options ENABLE ROW LEVEL SECURITY;
```

## public.brands

```sql
S:8285 CREATE TABLE public.brands (
S:8286     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8287     name_ar text NOT NULL,
S:8288     name_en text NOT NULL,
S:8289     slug_ar text NOT NULL,
S:8290     slug_en text NOT NULL,
S:8291     thumb_path text,
S:8292     sort integer DEFAULT 0 NOT NULL,
S:8293     is_active boolean DEFAULT true NOT NULL,
S:8294     deleted_at timestamp with time zone,
S:8295     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8296     description_ar text DEFAULT ''::text NOT NULL,
S:8297     description_en text DEFAULT ''::text NOT NULL,
S:8298     country_ar text DEFAULT ''::text NOT NULL,
S:8299     country_en text DEFAULT ''::text NOT NULL,
S:8300     founded_year integer,
S:8301     review_status text DEFAULT 'approved'::text NOT NULL,
S:8302     proposed_by uuid,
S:8303     proposed_vendor_id uuid,
S:8304     proposed_at timestamp with time zone,
S:8305     review_note text,
S:8306     CONSTRAINT brands_founded_year_check CHECK (((founded_year IS NULL) OR ((founded_year >= 1500) AND (founded_year <= 2100)))),
S:8307     CONSTRAINT brands_review_status_check CHECK ((review_status = ANY (ARRAY['approved'::text, 'pending'::text, 'rejected'::text])))
S:8308 );
S:27254 GRANT ALL ON TABLE public.brands TO service_role;
S:27255 GRANT SELECT ON TABLE public.brands TO anon;
S:27256 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.brands TO authenticated;
S:23464 CREATE POLICY brands_read_admin ON public.brands FOR SELECT TO authenticated USING (( SELECT public.has_catalog('brands'::text) AS has_catalog));
S:23471 CREATE POLICY brands_read_own_proposed ON public.brands FOR SELECT TO authenticated USING (((deleted_at IS NULL) AND ((proposed_by = auth.uid()) OR (review_status = 'pending'::text))));
S:23478 CREATE POLICY brands_read_public ON public.brands FOR SELECT TO authenticated, anon USING ((is_active AND (deleted_at IS NULL)));
S:23485 CREATE POLICY brands_read_reviewers ON public.brands FOR SELECT TO authenticated USING ((( SELECT public.has_permission('products.review'::text) AS has_permission) OR ( SELECT public.has_permission('products.view'::text) AS has_permission)));
S:23492 CREATE POLICY brands_write_admin ON public.brands TO authenticated USING (( SELECT public.has_catalog('brands'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('brands'::text) AS has_catalog));
S:23458 ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;
```

## public.categories

```sql
S:8315 CREATE TABLE public.categories (
S:8316     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8317     parent_id uuid,
S:8318     depth integer DEFAULT 1 NOT NULL,
S:8319     path text DEFAULT ''::text NOT NULL,
S:8320     slug_ar text NOT NULL,
S:8321     slug_en text NOT NULL,
S:8322     name_ar text NOT NULL,
S:8323     name_en text NOT NULL,
S:8324     description_ar text DEFAULT ''::text NOT NULL,
S:8325     description_en text DEFAULT ''::text NOT NULL,
S:8326     thumb_path text,
S:8327     sort integer DEFAULT 0 NOT NULL,
S:8328     is_active boolean DEFAULT true NOT NULL,
S:8329     show_in_header boolean DEFAULT false NOT NULL,
S:8330     deleted_at timestamp with time zone,
S:8331     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8332     source_key text,
S:8333     icon text,
S:8334     CONSTRAINT categories_depth_check CHECK (((depth >= 1) AND (depth <= 4)))
S:8335 );
S:27263 GRANT ALL ON TABLE public.categories TO service_role;
S:27264 GRANT SELECT ON TABLE public.categories TO anon;
S:27265 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.categories TO authenticated;
S:23525 CREATE POLICY categories_read_admin ON public.categories FOR SELECT TO authenticated USING (( SELECT public.has_catalog('categories'::text) AS has_catalog));
S:23532 CREATE POLICY categories_read_public ON public.categories FOR SELECT TO authenticated, anon USING ((is_active AND (deleted_at IS NULL)));
S:23539 CREATE POLICY categories_write_admin ON public.categories TO authenticated USING (( SELECT public.has_catalog('categories'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('categories'::text) AS has_catalog));
S:23519 ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
```

## public.event_discounts

```sql
S:8349 CREATE TABLE public.event_discounts (
S:8350     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8351     event_id uuid NOT NULL,
S:8352     scope text NOT NULL,
S:8353     ref_id uuid NOT NULL,
S:8354     percent integer NOT NULL,
S:8355     max_discount_piastres integer,
S:8356     CONSTRAINT event_discounts_max_discount_piastres_check CHECK (((max_discount_piastres IS NULL) OR (max_discount_piastres > 0))),
S:8357     CONSTRAINT event_discounts_percent_check CHECK (((percent >= 1) AND (percent <= 90))),
S:8358     CONSTRAINT event_discounts_scope_check CHECK ((scope = ANY (ARRAY['category'::text, 'product'::text])))
S:8359 );
S:27272 GRANT ALL ON TABLE public.event_discounts TO service_role;
S:27273 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.event_discounts TO authenticated;
S:23751 CREATE POLICY event_discounts_admin_all ON public.event_discounts TO authenticated USING (( SELECT public.has_permission('events.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('events.manage'::text) AS has_permission));
S:23745 ALTER TABLE public.event_discounts ENABLE ROW LEVEL SECURITY;
```

## public.event_vendors

```sql
S:8366 CREATE TABLE public.event_vendors (
S:8367     event_id uuid NOT NULL,
S:8368     vendor_id uuid NOT NULL,
S:8369     status text DEFAULT 'auto'::text NOT NULL,
S:8370     CONSTRAINT event_vendors_status_check CHECK ((status = ANY (ARRAY['auto'::text, 'accepted'::text, 'refused'::text])))
S:8371 );
S:27280 GRANT ALL ON TABLE public.event_vendors TO service_role;
S:27281 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.event_vendors TO authenticated;
S:23764 CREATE POLICY event_vendors_admin_all ON public.event_vendors TO authenticated USING (( SELECT public.has_permission('events.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('events.manage'::text) AS has_permission));
S:23758 ALTER TABLE public.event_vendors ENABLE ROW LEVEL SECURITY;
```

## public.events

```sql
S:8378 CREATE TABLE public.events (
S:8379     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8380     name_ar text NOT NULL,
S:8381     name_en text NOT NULL,
S:8382     desc_ar text DEFAULT ''::text NOT NULL,
S:8383     desc_en text DEFAULT ''::text NOT NULL,
S:8384     starts_at timestamp with time zone NOT NULL,
S:8385     ends_at timestamp with time zone NOT NULL,
S:8386     status text DEFAULT 'draft'::text NOT NULL,
S:8387     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8388     CONSTRAINT events_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'ended'::text])))
S:8389 );
S:27288 GRANT ALL ON TABLE public.events TO service_role;
S:27289 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.events TO authenticated;
S:23777 CREATE POLICY events_admin_all ON public.events TO authenticated USING (( SELECT public.has_permission('events.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('events.manage'::text) AS has_permission));
S:23771 ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
```

## public.order_items

```sql
S:8396 CREATE TABLE public.order_items (
S:8397     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8398     order_id uuid NOT NULL,
S:8399     group_id uuid NOT NULL,
S:8400     vendor_id uuid NOT NULL,
S:8401     variant_id uuid NOT NULL,
S:8402     product_id uuid NOT NULL,
S:8403     leaf_category_id uuid NOT NULL,
S:8404     product_name_ar text DEFAULT ''::text NOT NULL,
S:8405     product_name_en text DEFAULT ''::text NOT NULL,
S:8406     option_key text DEFAULT ''::text NOT NULL,
S:8407     sku text,
S:8408     image_path text,
S:8409     unit_price_piastres integer NOT NULL,
S:8410     qty integer NOT NULL,
S:8411     line_total_piastres integer NOT NULL,
S:8412     coupon_discount_piastres integer DEFAULT 0 NOT NULL,
S:8413     commission_piastres integer DEFAULT 0 NOT NULL,
S:8414     commission_rate_bps integer DEFAULT 0 NOT NULL,
S:8415     is_fragile boolean DEFAULT false NOT NULL,
S:8416     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8417     CONSTRAINT order_items_commission_piastres_check CHECK ((commission_piastres >= 0)),
S:8418     CONSTRAINT order_items_commission_rate_bps_check CHECK (((commission_rate_bps >= 0) AND (commission_rate_bps <= 10000))),
S:8419     CONSTRAINT order_items_coupon_discount_piastres_check CHECK ((coupon_discount_piastres >= 0)),
S:8420     CONSTRAINT order_items_line_total_piastres_check CHECK ((line_total_piastres > 0)),
S:8421     CONSTRAINT order_items_qty_check CHECK ((qty > 0)),
S:8422     CONSTRAINT order_items_unit_price_piastres_check CHECK ((unit_price_piastres > 0))
S:8423 );
S:27296 GRANT ALL ON TABLE public.order_items TO authenticated;
S:27297 GRANT ALL ON TABLE public.order_items TO service_role;
S:23864 CREATE POLICY items_select_reader ON public.order_items FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id()) OR (EXISTS ( SELECT 1
S:23865    FROM public.orders o
S:23866   WHERE ((o.id = order_items.order_id) AND (o.user_id = auth.uid()))))));
S:24055 ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
```

## public.orders

```sql
S:8430 CREATE TABLE public.orders (
S:8431     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8432     number text NOT NULL,
S:8433     attempt_key uuid,
S:8434     user_id uuid NOT NULL,
S:8435     email text NOT NULL,
S:8436     phone_primary text NOT NULL,
S:8437     phone_alternate text NOT NULL,
S:8438     ship_name text NOT NULL,
S:8439     governorate_id smallint NOT NULL,
S:8440     area_id bigint NOT NULL,
S:8441     address1 text NOT NULL,
S:8442     address2 text,
S:8443     postal_code text,
S:8444     status text DEFAULT 'pending_payment'::text NOT NULL,
S:8445     payment_method text NOT NULL,
S:8446     payment_status text DEFAULT 'unpaid'::text NOT NULL,
S:8447     subtotal_piastres integer NOT NULL,
S:8448     discount_piastres integer DEFAULT 0 NOT NULL,
S:8449     shipping_fee_piastres integer DEFAULT 0 NOT NULL,
S:8450     total_piastres integer NOT NULL,
S:8451     coupon_id uuid,
S:8452     coupon_code text,
S:8453     delivered_at timestamp with time zone,
S:8454     cancel_reason text,
S:8455     cancelled_at timestamp with time zone,
S:8456     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8457     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8458     shipping_lat double precision,
S:8459     shipping_lng double precision,
S:8460     shipping_geo_accuracy_m integer,
S:8461     payment_mode text DEFAULT 'live'::text NOT NULL,
S:8462     kashier_session_id text,
S:8463     wallet_paid_piastres integer DEFAULT 0 NOT NULL,
S:8464     exchange_request_id uuid,
S:8465     CONSTRAINT orders_discount_piastres_check CHECK ((discount_piastres >= 0)),
S:8466     CONSTRAINT orders_payment_method_check CHECK ((payment_method = ANY (ARRAY['kashier'::text, 'cod'::text, 'wallet'::text]))),
S:8467     CONSTRAINT orders_payment_mode_check CHECK ((payment_mode = ANY (ARRAY['live'::text, 'test'::text]))),
S:8468     CONSTRAINT orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'paid'::text, 'cod_pending'::text, 'cod_collected'::text, 'partially_refunded'::text, 'refunded'::text]))),
S:8469     CONSTRAINT orders_phone_alternate_e164 CHECK ((phone_alternate ~ '^\+201(0|1|2|5)[0-9]{8}$'::text)),
S:8470     CONSTRAINT orders_phone_primary_e164 CHECK ((phone_primary ~ '^\+201(0|1|2|5)[0-9]{8}$'::text)),
S:8471     CONSTRAINT orders_phones_differ CHECK ((phone_alternate <> phone_primary)),
S:8472     CONSTRAINT orders_shipping_fee_piastres_check CHECK ((shipping_fee_piastres >= 0)),
S:8473     CONSTRAINT orders_shipping_geo_accuracy_m_check CHECK (((shipping_geo_accuracy_m IS NULL) OR ((shipping_geo_accuracy_m >= 1) AND (shipping_geo_accuracy_m <= 5000)))),
S:8474     CONSTRAINT orders_shipping_lat_check CHECK (((shipping_lat IS NULL) OR ((shipping_lat >= (21.0)::double precision) AND (shipping_lat <= (31.8)::double precision)))),
S:8475     CONSTRAINT orders_shipping_lng_check CHECK (((shipping_lng IS NULL) OR ((shipping_lng >= (24.0)::double precision) AND (shipping_lng <= (37.0)::double precision)))),
S:8476     CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'processing'::text, 'on_hold'::text, 'completed'::text, 'cancelled'::text]))),
S:8477     CONSTRAINT orders_subtotal_piastres_check CHECK ((subtotal_piastres >= 0)),
S:8478     CONSTRAINT orders_total_consistent CHECK ((total_piastres = ((subtotal_piastres - discount_piastres) + shipping_fee_piastres))),
S:8479     CONSTRAINT orders_total_piastres_check CHECK ((total_piastres >= 0)),
S:8480     CONSTRAINT orders_wallet_paid_check CHECK (((wallet_paid_piastres >= 0) AND (wallet_paid_piastres <= total_piastres)))
S:8481 );
S:27304 GRANT ALL ON TABLE public.orders TO authenticated;
S:27305 GRANT ALL ON TABLE public.orders TO service_role;
S:24098 CREATE POLICY orders_select_own ON public.orders FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission)));
S:24092 ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
```

## public.product_home_picks

```sql
S:8495 CREATE TABLE public.product_home_picks (
S:8496     product_id uuid NOT NULL,
S:8497     section text NOT NULL,
S:8498     starts_at timestamp with time zone,
S:8499     ends_at timestamp with time zone,
S:8500     created_by uuid DEFAULT auth.uid(),
S:8501     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8502     CONSTRAINT product_home_picks_check CHECK (((ends_at IS NULL) OR (starts_at IS NULL) OR (ends_at > starts_at))),
S:8503     CONSTRAINT product_home_picks_section_check CHECK ((section = ANY (ARRAY['featured'::text, 'best'::text, 'discounts'::text, 'best_selling'::text, 'top_rated'::text, 'recent'::text])))
S:8504 );
S:27312 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.product_home_picks TO anon;
S:27313 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.product_home_picks TO authenticated;
S:27314 GRANT ALL ON TABLE public.product_home_picks TO service_role;
S:24317 CREATE POLICY product_home_picks_staff_read ON public.product_home_picks FOR SELECT TO authenticated USING ((( SELECT public.is_admin() AS is_admin) OR ( SELECT public.has_permission('products.review'::text) AS has_permission)));
S:24311 ALTER TABLE public.product_home_picks ENABLE ROW LEVEL SECURITY;
```

## public.product_media

```sql
S:8511 CREATE TABLE public.product_media (
S:8512     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8513     product_id uuid NOT NULL,
S:8514     kind text DEFAULT 'image'::text NOT NULL,
S:8515     path text NOT NULL,
S:8516     "position" smallint DEFAULT 0 NOT NULL,
S:8517     CONSTRAINT product_media_kind_check CHECK ((kind = ANY (ARRAY['image'::text, 'video'::text])))
S:8518 );
S:27321 GRANT ALL ON TABLE public.product_media TO service_role;
S:27322 GRANT SELECT ON TABLE public.product_media TO anon;
S:27323 GRANT SELECT ON TABLE public.product_media TO authenticated;
S:24330 CREATE POLICY product_media_read ON public.product_media FOR SELECT TO authenticated, anon USING ((public.product_is_public(product_id) OR public.product_owned_or_admin(product_id)));
S:24324 ALTER TABLE public.product_media ENABLE ROW LEVEL SECURITY;
```

## public.products

```sql
S:8525 CREATE TABLE public.products (
S:8526     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8527     vendor_id uuid NOT NULL,
S:8528     leaf_category_id uuid,
S:8529     brand_id uuid,
S:8530     name_ar text DEFAULT ''::text NOT NULL,
S:8531     name_en text DEFAULT ''::text NOT NULL,
S:8532     slug_ar text DEFAULT ''::text NOT NULL,
S:8533     slug_en text DEFAULT ''::text NOT NULL,
S:8534     desc_ar text DEFAULT ''::text NOT NULL,
S:8535     desc_en text DEFAULT ''::text NOT NULL,
S:8536     short_ar text DEFAULT ''::text NOT NULL,
S:8537     short_en text DEFAULT ''::text NOT NULL,
S:8538     is_fragile boolean DEFAULT false NOT NULL,
S:8539     shipping_mode text DEFAULT 'platform'::text NOT NULL,
S:8540     shipping_class text DEFAULT 'standard'::text NOT NULL,
S:8541     weight_g integer,
S:8542     dims jsonb DEFAULT '{}'::jsonb NOT NULL,
S:8543     status text DEFAULT 'draft'::text NOT NULL,
S:8544     rejection_reason text,
S:8545     sale_starts_at timestamp with time zone,
S:8546     sale_ends_at timestamp with time zone,
S:8547     specs jsonb DEFAULT '{}'::jsonb NOT NULL,
S:8548     search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('arabic'::regconfig, ((COALESCE(name_ar, ''::text) || ' '::text) || COALESCE(name_en, ''::text)))) STORED,
S:8549     published_at timestamp with time zone,
S:8550     submitted_at timestamp with time zone,
S:8551     deleted_at timestamp with time zone,
S:8552     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8553     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8554     featured_until timestamp with time zone,
S:8555     featured_permanent boolean DEFAULT false NOT NULL,
S:8556     event_hidden boolean DEFAULT false NOT NULL,
S:8557     source text DEFAULT 'vendor'::text NOT NULL,
S:8558     admin_note text,
S:8559     featured_by_vendor boolean DEFAULT false NOT NULL,
S:8560     review_note text,
S:8561     rejected_final boolean DEFAULT false NOT NULL,
S:8562     reviewed_at timestamp with time zone,
S:8563     reviewed_by uuid,
S:8564     size_chart jsonb,
S:8565     CONSTRAINT products_shipping_mode_check CHECK ((shipping_mode = ANY (ARRAY['platform'::text, 'vendor'::text]))),
S:8566     CONSTRAINT products_source_check CHECK ((source = ANY (ARRAY['vendor'::text, 'admin'::text, 'import'::text]))),
S:8567     CONSTRAINT products_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'approved'::text, 'rejected'::text]))),
S:8568     CONSTRAINT products_weight_g_check CHECK (((weight_g IS NULL) OR (weight_g >= 0)))
S:8569 );
S:27330 GRANT ALL ON TABLE public.products TO service_role;
S:27331 GRANT SELECT ON TABLE public.products TO anon;
S:27332 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.products TO authenticated;
S:24356 CREATE POLICY products_delete_own ON public.products FOR DELETE TO authenticated USING (((EXISTS ( SELECT 1
S:24357    FROM public.vendors v
S:24358   WHERE ((v.id = products.vendor_id) AND (v.owner_id = auth.uid())))) AND (status = ANY (ARRAY['draft'::text, 'rejected'::text]))));
S:24365 CREATE POLICY products_insert_own ON public.products FOR INSERT TO authenticated WITH CHECK (((EXISTS ( SELECT 1
S:24366    FROM public.vendors v
S:24367   WHERE ((v.id = products.vendor_id) AND (v.owner_id = auth.uid())))) AND (status = 'draft'::text)));
S:24374 CREATE POLICY products_select_admin ON public.products FOR SELECT TO authenticated USING ((( SELECT public.has_permission('products.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission)));
S:24381 CREATE POLICY products_select_own ON public.products FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
S:24382    FROM public.vendors v
S:24383   WHERE ((v.id = products.vendor_id) AND (v.owner_id = auth.uid())))));
S:24390 CREATE POLICY products_select_public ON public.products FOR SELECT TO authenticated, anon USING (((deleted_at IS NULL) AND public.product_is_public(id)));
S:24397 CREATE POLICY products_update_own ON public.products FOR UPDATE TO authenticated USING (((EXISTS ( SELECT 1
S:24398    FROM public.vendors v
S:24399   WHERE ((v.id = products.vendor_id) AND (v.owner_id = auth.uid())))) AND (status = ANY (ARRAY['draft'::text, 'rejected'::text])))) WITH CHECK (((EXISTS ( SELECT 1
S:24400    FROM public.vendors v
S:24401   WHERE ((v.id = products.vendor_id) AND (v.owner_id = auth.uid())))) AND (status = ANY (ARRAY['draft'::text, 'rejected'::text]))));
S:24350 ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
```

## public.reviews

```sql
S:8576 CREATE TABLE public.reviews (
S:8577     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8578     product_id uuid NOT NULL,
S:8579     vendor_id uuid NOT NULL,
S:8580     customer_id uuid NOT NULL,
S:8581     order_item_id uuid,
S:8582     rating numeric(2,1) NOT NULL,
S:8583     title text DEFAULT ''::text NOT NULL,
S:8584     body text DEFAULT ''::text NOT NULL,
S:8585     status text DEFAULT 'pending'::text NOT NULL,
S:8586     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8587     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8588     media jsonb DEFAULT '[]'::jsonb NOT NULL,
S:8589     CONSTRAINT reviews_rating_check CHECK (((rating >= 0.5) AND (rating <= (5)::numeric))),
S:8590     CONSTRAINT reviews_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'published'::text, 'spam'::text, 'trash'::text])))
S:8591 );
S:27339 GRANT ALL ON TABLE public.reviews TO service_role;
S:27340 GRANT SELECT ON TABLE public.reviews TO anon;
S:27341 GRANT SELECT ON TABLE public.reviews TO authenticated;
S:24515 CREATE POLICY reviews_admin_all ON public.reviews TO authenticated USING (( SELECT public.has_permission('reviews.moderate'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('reviews.moderate'::text) AS has_permission));
S:24522 CREATE POLICY reviews_buyer_delete ON public.reviews FOR DELETE TO authenticated USING (((customer_id = auth.uid()) AND (status = ANY (ARRAY['pending'::text, 'published'::text]))));
S:24529 CREATE POLICY reviews_buyer_update ON public.reviews FOR UPDATE TO authenticated USING (((customer_id = auth.uid()) AND (status = ANY (ARRAY['pending'::text, 'published'::text])))) WITH CHECK (((customer_id = auth.uid()) AND (status = 'pending'::text)));
S:24536 CREATE POLICY reviews_read_own ON public.reviews FOR SELECT TO authenticated USING ((customer_id = auth.uid()));
S:24543 CREATE POLICY reviews_read_published ON public.reviews FOR SELECT TO authenticated, anon USING ((status = 'published'::text));
S:24509 ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
```

## public.vendors

```sql
S:8598 CREATE TABLE public.vendors (
S:8599     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8600     owner_id uuid NOT NULL,
S:8601     slug text NOT NULL,
S:8602     store_name_ar text DEFAULT ''::text NOT NULL,
S:8603     store_name_en text DEFAULT ''::text NOT NULL,
S:8604     short_desc_ar text DEFAULT ''::text NOT NULL,
S:8605     short_desc_en text DEFAULT ''::text NOT NULL,
S:8606     welcome_msg_ar text DEFAULT ''::text NOT NULL,
S:8607     welcome_msg_en text DEFAULT ''::text NOT NULL,
S:8608     logo_path text,
S:8609     banner_path text,
S:8610     category_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
S:8611     first_name text DEFAULT ''::text NOT NULL,
S:8612     last_name text DEFAULT ''::text NOT NULL,
S:8613     phone text,
S:8614     country text DEFAULT 'EG'::text NOT NULL,
S:8615     governorate_id smallint,
S:8616     area_id bigint,
S:8617     address1 text DEFAULT ''::text NOT NULL,
S:8618     address2 text DEFAULT ''::text NOT NULL,
S:8619     postal_code text DEFAULT ''::text NOT NULL,
S:8620     socials jsonb DEFAULT '{}'::jsonb NOT NULL,
S:8621     status text DEFAULT 'draft'::text NOT NULL,
S:8622     rejection_reason text,
S:8623     verification_status text DEFAULT 'unverified'::text NOT NULL,
S:8624     verification_note text,
S:8625     grace_until timestamp with time zone,
S:8626     submitted_at timestamp with time zone,
S:8627     reviewed_by uuid,
S:8628     reviewed_at timestamp with time zone,
S:8629     onboarding_step smallint DEFAULT 1 NOT NULL,
S:8630     terms_version text,
S:8631     terms_accepted_at timestamp with time zone,
S:8632     terms_signature text,
S:8633     level_id uuid,
S:8634     is_featured boolean DEFAULT false NOT NULL,
S:8635     hidden_from_listings boolean DEFAULT false NOT NULL,
S:8636     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8637     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8638     commission_mode text DEFAULT 'inherit'::text NOT NULL,
S:8639     commission_fixed_percent numeric(5,2),
S:8640     allow_direct_publish boolean DEFAULT false NOT NULL,
S:8641     can_change_order_status boolean DEFAULT true NOT NULL,
S:8642     featured_until timestamp with time zone,
S:8643     featured_permanent boolean DEFAULT false NOT NULL,
S:8644     ban_reason text,
S:8645     hidden_reason text,
S:8646     suspension_reason text,
S:8647     suspended_at timestamp with time zone,
S:8648     grace_started_at timestamp with time zone,
S:8649     team_listed boolean DEFAULT false NOT NULL,
S:8650     team_products_hidden boolean DEFAULT false NOT NULL,
S:8651     CONSTRAINT vendors_commission_fixed_percent_check CHECK (((commission_fixed_percent IS NULL) OR ((commission_fixed_percent >= (0)::numeric) AND (commission_fixed_percent <= (100)::numeric)))),
S:8652     CONSTRAINT vendors_commission_mode_check CHECK ((commission_mode = ANY (ARRAY['inherit'::text, 'fixed'::text, 'category'::text]))),
S:8653     CONSTRAINT vendors_onboarding_step_check CHECK (((onboarding_step >= 1) AND (onboarding_step <= 6))),
S:8654     CONSTRAINT vendors_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'active'::text, 'rejected'::text, 'suspended'::text]))),
S:8655     CONSTRAINT vendors_verification_status_check CHECK ((verification_status = ANY (ARRAY['unverified'::text, 'submitted'::text, 'needs_changes'::text, 'verified'::text, 'rejected'::text, 'grace_expired'::text])))
S:8656 );
S:27348 GRANT ALL ON TABLE public.vendors TO service_role;
S:27349 GRANT SELECT,INSERT,DELETE ON TABLE public.vendors TO authenticated;
S:27356 GRANT UPDATE(slug) ON TABLE public.vendors TO authenticated;
S:27363 GRANT UPDATE(store_name_ar) ON TABLE public.vendors TO authenticated;
S:27370 GRANT UPDATE(store_name_en) ON TABLE public.vendors TO authenticated;
S:27377 GRANT UPDATE(short_desc_ar) ON TABLE public.vendors TO authenticated;
S:27384 GRANT UPDATE(short_desc_en) ON TABLE public.vendors TO authenticated;
S:27391 GRANT UPDATE(welcome_msg_ar) ON TABLE public.vendors TO authenticated;
S:27398 GRANT UPDATE(welcome_msg_en) ON TABLE public.vendors TO authenticated;
S:27405 GRANT UPDATE(logo_path) ON TABLE public.vendors TO authenticated;
S:27412 GRANT UPDATE(banner_path) ON TABLE public.vendors TO authenticated;
S:27419 GRANT UPDATE(category_ids) ON TABLE public.vendors TO authenticated;
S:27426 GRANT UPDATE(first_name) ON TABLE public.vendors TO authenticated;
S:27433 GRANT UPDATE(last_name) ON TABLE public.vendors TO authenticated;
S:27440 GRANT UPDATE(phone) ON TABLE public.vendors TO authenticated;
S:27447 GRANT UPDATE(governorate_id) ON TABLE public.vendors TO authenticated;
S:27454 GRANT UPDATE(area_id) ON TABLE public.vendors TO authenticated;
S:27461 GRANT UPDATE(address1) ON TABLE public.vendors TO authenticated;
S:27468 GRANT UPDATE(address2) ON TABLE public.vendors TO authenticated;
S:27475 GRANT UPDATE(postal_code) ON TABLE public.vendors TO authenticated;
S:27482 GRANT UPDATE(socials) ON TABLE public.vendors TO authenticated;
S:27489 GRANT UPDATE(onboarding_step) ON TABLE public.vendors TO authenticated;
S:25125 CREATE POLICY vendors_delete_own_draft ON public.vendors FOR DELETE TO authenticated USING (((owner_id = auth.uid()) AND (status = 'draft'::text)));
S:25132 CREATE POLICY vendors_insert_own ON public.vendors FOR INSERT TO authenticated WITH CHECK (((owner_id = auth.uid()) AND (status = 'draft'::text)));
S:25139 CREATE POLICY vendors_select_admin ON public.vendors FOR SELECT TO authenticated USING ((( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission) OR ( SELECT public.has_permission('products.view'::text) AS has_permission)));
S:25146 CREATE POLICY vendors_select_own ON public.vendors FOR SELECT TO authenticated USING ((owner_id = auth.uid()));
S:25153 CREATE POLICY vendors_update_own ON public.vendors FOR UPDATE TO authenticated USING (((owner_id = auth.uid()) AND (status <> 'suspended'::text))) WITH CHECK ((owner_id = auth.uid()));
S:25119 ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
```

## public.variant_group_media

```sql
S:8682 CREATE TABLE public.variant_group_media (
S:8683     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8684     group_id uuid NOT NULL,
S:8685     path text NOT NULL,
S:8686     "position" smallint DEFAULT 0 NOT NULL
S:8687 );
S:27505 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.variant_group_media TO anon;
S:27506 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.variant_group_media TO authenticated;
S:27507 GRANT ALL ON TABLE public.variant_group_media TO service_role;
S:24956 CREATE POLICY variant_group_media_read ON public.variant_group_media FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
S:24957    FROM public.variant_groups g
S:24958   WHERE ((g.id = variant_group_media.group_id) AND (((g.deleted_at IS NULL) AND public.product_is_public(g.product_id)) OR public.product_owned_or_admin(g.product_id))))));
S:24950 ALTER TABLE public.variant_group_media ENABLE ROW LEVEL SECURITY;
```

## public.variant_groups

```sql
S:8694 CREATE TABLE public.variant_groups (
S:8695     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8696     product_id uuid NOT NULL,
S:8697     color_option_id uuid,
S:8698     price_piastres integer,
S:8699     sale_price_piastres integer,
S:8700     sale_starts_at timestamp with time zone,
S:8701     sale_ends_at timestamp with time zone,
S:8702     sort integer DEFAULT 0 NOT NULL,
S:8703     deleted_at timestamp with time zone,
S:8704     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8705     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8706     CONSTRAINT variant_groups_price_check CHECK (((price_piastres IS NULL) OR (price_piastres > 0))),
S:8707     CONSTRAINT variant_groups_sale_check CHECK (((sale_price_piastres IS NULL) OR (sale_price_piastres > 0))),
S:8708     CONSTRAINT variant_groups_window_check CHECK (((sale_ends_at IS NULL) OR (sale_starts_at IS NULL) OR (sale_ends_at > sale_starts_at)))
S:8709 );
S:27514 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.variant_groups TO anon;
S:27515 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.variant_groups TO authenticated;
S:27516 GRANT ALL ON TABLE public.variant_groups TO service_role;
S:24971 CREATE POLICY variant_groups_read ON public.variant_groups FOR SELECT TO authenticated, anon USING ((((deleted_at IS NULL) AND public.product_is_public(product_id)) OR public.product_owned_or_admin(product_id)));
S:24965 ALTER TABLE public.variant_groups ENABLE ROW LEVEL SECURITY;
```

## public.variants

```sql
S:8716 CREATE TABLE public.variants (
S:8717     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8718     product_id uuid NOT NULL,
S:8719     sku text,
S:8720     option_key text DEFAULT ''::text NOT NULL,
S:8721     option_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
S:8722     price_piastres integer,
S:8723     sale_price_piastres integer,
S:8724     stock integer DEFAULT 0 NOT NULL,
S:8725     image_path text,
S:8726     is_active boolean DEFAULT true NOT NULL,
S:8727     deleted_at timestamp with time zone,
S:8728     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8729     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:8730     group_id uuid,
S:8731     size_option_id uuid,
S:8732     sale_starts_at timestamp with time zone,
S:8733     sale_ends_at timestamp with time zone,
S:8734     ram_option_id uuid,
S:8735     sku_custom boolean DEFAULT false NOT NULL,
S:8736     CONSTRAINT variants_price_piastres_check CHECK (((price_piastres IS NULL) OR (price_piastres > 0))),
S:8737     CONSTRAINT variants_sale_price_piastres_check CHECK (((sale_price_piastres IS NULL) OR (sale_price_piastres > 0))),
S:8738     CONSTRAINT variants_stock_check CHECK ((stock >= 0))
S:8739 );
S:27523 GRANT ALL ON TABLE public.variants TO service_role;
S:27524 GRANT SELECT ON TABLE public.variants TO anon;
S:27525 GRANT SELECT ON TABLE public.variants TO authenticated;
S:24984 CREATE POLICY variants_read ON public.variants FOR SELECT TO authenticated, anon USING ((((deleted_at IS NULL) AND public.product_is_public(product_id)) OR public.product_owned_or_admin(product_id)));
S:24978 ALTER TABLE public.variants ENABLE ROW LEVEL SECURITY;
```

## public.vendor_levels

```sql
S:8746 CREATE TABLE public.vendor_levels (
S:8747     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:8748     name_ar text NOT NULL,
S:8749     name_en text NOT NULL,
S:8750     icon text,
S:8751     min_successful_orders integer DEFAULT 0 NOT NULL,
S:8752     rewards jsonb DEFAULT '{}'::jsonb NOT NULL,
S:8753     sort integer DEFAULT 0 NOT NULL,
S:8754     is_active boolean DEFAULT true NOT NULL,
S:8755     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:8756     description_ar text DEFAULT ''::text NOT NULL,
S:8757     description_en text DEFAULT ''::text NOT NULL,
S:8758     color text DEFAULT '#C8102E'::text NOT NULL,
S:8759     CONSTRAINT vendor_levels_min_successful_orders_check CHECK ((min_successful_orders >= 0))
S:8760 );
S:27532 GRANT ALL ON TABLE public.vendor_levels TO service_role;
S:27533 GRANT SELECT ON TABLE public.vendor_levels TO anon;
S:27534 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.vendor_levels TO authenticated;
S:25084 CREATE POLICY vendor_levels_read ON public.vendor_levels FOR SELECT TO authenticated, anon USING (is_active);
S:25091 CREATE POLICY vendor_levels_write_admin ON public.vendor_levels TO authenticated USING (( SELECT public.has_permission('levels.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('levels.manage'::text) AS has_permission));
S:25078 ALTER TABLE public.vendor_levels ENABLE ROW LEVEL SECURITY;
```

## public.service_orders

```sql
S:10296 CREATE TABLE public.service_orders (
S:10297     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:10298     number text NOT NULL,
S:10299     attempt_key uuid NOT NULL,
S:10300     vendor_id uuid NOT NULL,
S:10301     service_id uuid,
S:10302     service_snapshot jsonb NOT NULL,
S:10303     quantity integer DEFAULT 1 NOT NULL,
S:10304     amount_piastres integer DEFAULT 0 NOT NULL,
S:10305     payment_method text,
S:10306     payment_mode text DEFAULT 'live'::text NOT NULL,
S:10307     payment_status text DEFAULT 'unpaid'::text NOT NULL,
S:10308     kashier_session_id text,
S:10309     status text DEFAULT 'pending_payment'::text NOT NULL,
S:10310     brief text DEFAULT ''::text NOT NULL,
S:10311     product_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
S:10312     attachments text[] DEFAULT '{}'::text[] NOT NULL,
S:10313     preferred_date date,
S:10314     scheduled_at timestamp with time zone,
S:10315     delivery_note text,
S:10316     delivered_files text[] DEFAULT '{}'::text[] NOT NULL,
S:10317     delivered_links text[] DEFAULT '{}'::text[] NOT NULL,
S:10318     quote_note text,
S:10319     reject_reason text,
S:10320     refund_method text,
S:10321     created_by uuid,
S:10322     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:10323     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:10324     paid_at timestamp with time zone,
S:10325     delivered_at timestamp with time zone,
S:10326     completed_at timestamp with time zone,
S:10327     refunded_at timestamp with time zone,
S:10328     CONSTRAINT service_orders_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:10329     CONSTRAINT service_orders_payment_method_check CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['card'::text, 'wallet'::text])))),
S:10330     CONSTRAINT service_orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'paid'::text, 'refunded'::text]))),
S:10331     CONSTRAINT service_orders_quantity_check CHECK ((quantity >= 1)),
S:10332     CONSTRAINT service_orders_refund_method_check CHECK (((refund_method IS NULL) OR (refund_method = 'wallet'::text))),
S:10333     CONSTRAINT service_orders_status_check CHECK ((status = ANY (ARRAY['awaiting_quote'::text, 'pending_payment'::text, 'new'::text, 'scheduled'::text, 'in_progress'::text, 'delivered'::text, 'completed'::text, 'cancelled'::text, 'rejected'::text])))
S:10334 );
S:27712 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_orders TO anon;
S:27713 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_orders TO authenticated;
S:27714 GRANT ALL ON TABLE public.service_orders TO service_role;
S:24626 CREATE POLICY service_orders_read ON public.service_orders FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR ( SELECT public.has_permission('services.manage'::text) AS has_permission)));
S:24620 ALTER TABLE public.service_orders ENABLE ROW LEVEL SECURITY;
```

## public.services

```sql
S:10405 CREATE TABLE public.services (
S:10406     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:10407     group_id uuid,
S:10408     code text,
S:10409     name_ar text NOT NULL,
S:10410     name_en text NOT NULL,
S:10411     desc_ar text DEFAULT ''::text NOT NULL,
S:10412     desc_en text DEFAULT ''::text NOT NULL,
S:10413     pricing text DEFAULT 'fixed'::text NOT NULL,
S:10414     price_piastres integer DEFAULT 0 NOT NULL,
S:10415     unit_ar text DEFAULT ''::text NOT NULL,
S:10416     unit_en text DEFAULT ''::text NOT NULL,
S:10417     min_qty integer DEFAULT 1 NOT NULL,
S:10418     max_qty integer DEFAULT 1000 NOT NULL,
S:10419     includes jsonb DEFAULT '[]'::jsonb NOT NULL,
S:10420     badge_ar text DEFAULT ''::text NOT NULL,
S:10421     badge_en text DEFAULT ''::text NOT NULL,
S:10422     delivery_days integer,
S:10423     cover_path text,
S:10424     needs_products boolean DEFAULT false NOT NULL,
S:10425     sort integer DEFAULT 0 NOT NULL,
S:10426     is_active boolean DEFAULT true NOT NULL,
S:10427     is_featured boolean DEFAULT false NOT NULL,
S:10428     deleted_at timestamp with time zone,
S:10429     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:10430     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:10431     upload_mode text DEFAULT 'references'::text NOT NULL,
S:10432     units_included integer,
S:10433     CONSTRAINT services_check CHECK ((max_qty >= min_qty)),
S:10434     CONSTRAINT services_delivery_days_check CHECK (((delivery_days IS NULL) OR (delivery_days > 0))),
S:10435     CONSTRAINT services_max_qty_check CHECK ((max_qty >= 1)),
S:10436     CONSTRAINT services_min_qty_check CHECK ((min_qty >= 1)),
S:10437     CONSTRAINT services_price_piastres_check CHECK ((price_piastres >= 0)),
S:10438     CONSTRAINT services_pricing_check CHECK ((pricing = ANY (ARRAY['fixed'::text, 'per_unit'::text, 'quote'::text]))),
S:10439     CONSTRAINT services_units_included_check CHECK (((units_included IS NULL) OR (units_included > 0))),
S:10440     CONSTRAINT services_upload_mode_check CHECK ((upload_mode = ANY (ARRAY['none'::text, 'references'::text, 'work'::text])))
S:10441 );
S:27745 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.services TO anon;
S:27746 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.services TO authenticated;
S:27747 GRANT ALL ON TABLE public.services TO service_role;
S:24639 CREATE POLICY services_admin ON public.services TO authenticated USING (( SELECT public.has_permission('services.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('services.manage'::text) AS has_permission));
S:24646 CREATE POLICY services_read ON public.services FOR SELECT TO authenticated USING (((is_active AND (deleted_at IS NULL)) OR ( SELECT public.has_permission('services.manage'::text) AS has_permission)));
S:24633 ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
```

## public.achievement_goals

```sql
S:15274 CREATE TABLE public.achievement_goals (
S:15275     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15276     level_id uuid,
S:15277     badge_id uuid,
S:15278     goal_type text NOT NULL,
S:15279     target integer NOT NULL,
S:15280     min_rating numeric(2,1),
S:15281     duration_unit text,
S:15282     sort integer DEFAULT 0 NOT NULL,
S:15283     CONSTRAINT achievement_goals_owner_check CHECK (((level_id IS NULL) <> (badge_id IS NULL))),
S:15284     CONSTRAINT achievement_goals_rating_check CHECK (((min_rating IS NULL) OR ((min_rating >= (1)::numeric) AND (min_rating <= (5)::numeric)))),
S:15285     CONSTRAINT achievement_goals_target_check CHECK ((target > 0)),
S:15286     CONSTRAINT achievement_goals_type_check CHECK ((goal_type = ANY (ARRAY['successful_orders'::text, 'ratings'::text, 'withdrawals'::text, 'products'::text, 'membership'::text]))),
S:15287     CONSTRAINT achievement_goals_unit_check CHECK ((((goal_type = 'membership'::text) AND (duration_unit = ANY (ARRAY['days'::text, 'months'::text, 'years'::text]))) OR ((goal_type <> 'membership'::text) AND (duration_unit IS NULL))))
S:15288 );
S:28494 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.achievement_goals TO anon;
S:28495 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.achievement_goals TO authenticated;
S:28496 GRANT ALL ON TABLE public.achievement_goals TO service_role;
S:23122 CREATE POLICY achievement_goals_admin_write ON public.achievement_goals TO authenticated USING (( SELECT public.has_permission('badges.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('badges.manage'::text) AS has_permission));
S:23129 CREATE POLICY achievement_goals_read ON public.achievement_goals FOR SELECT TO authenticated, anon USING (true);
S:23116 ALTER TABLE public.achievement_goals ENABLE ROW LEVEL SECURITY;
```

## public.ad_campaign_daily

```sql
S:15295 CREATE TABLE public.ad_campaign_daily (
S:15296     campaign_id uuid NOT NULL,
S:15297     day date NOT NULL,
S:15298     views integer DEFAULT 0 NOT NULL,
S:15299     clicks integer DEFAULT 0 NOT NULL,
S:15300     CONSTRAINT ad_campaign_daily_clicks_check CHECK ((clicks >= 0)),
S:15301     CONSTRAINT ad_campaign_daily_views_check CHECK ((views >= 0))
S:15302 );
S:28503 GRANT ALL ON TABLE public.ad_campaign_daily TO service_role;
S:28504 GRANT SELECT ON TABLE public.ad_campaign_daily TO authenticated;
S:23162 CREATE POLICY ad_daily_read ON public.ad_campaign_daily FOR SELECT TO authenticated USING ((public.is_admin() OR public.has_permission('ads.manage'::text) OR (EXISTS ( SELECT 1
S:23163    FROM public.ad_campaigns c
S:23164   WHERE ((c.id = ad_campaign_daily.campaign_id) AND (c.vendor_id = public.own_vendor_id()))))));
S:23136 ALTER TABLE public.ad_campaign_daily ENABLE ROW LEVEL SECURITY;
```

## public.ad_event_dedupe

```sql
S:15309 CREATE TABLE public.ad_event_dedupe (
S:15310     campaign_id uuid NOT NULL,
S:15311     visitor_hash text NOT NULL,
S:15312     kind text NOT NULL,
S:15313     day date NOT NULL,
S:15314     CONSTRAINT ad_event_dedupe_kind_check CHECK ((kind = ANY (ARRAY['view'::text, 'click'::text]))),
S:15315     CONSTRAINT ad_event_dedupe_visitor_hash_check CHECK ((visitor_hash ~ '^[a-f0-9]{64}$'::text))
S:15316 );
S:28511 GRANT ALL ON TABLE public.ad_event_dedupe TO service_role;
S:23171 ALTER TABLE public.ad_event_dedupe ENABLE ROW LEVEL SECURITY;
```

## public.ad_order_payments

```sql
S:15323 CREATE TABLE public.ad_order_payments (
S:15324     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15325     order_id uuid NOT NULL,
S:15326     provider text NOT NULL,
S:15327     provider_ref text NOT NULL,
S:15328     amount_piastres integer NOT NULL,
S:15329     status text NOT NULL,
S:15330     failure_reason text,
S:15331     raw_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:15332     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15333     CONSTRAINT ad_order_payments_status_check CHECK ((status = ANY (ARRAY['succeeded'::text, 'failed'::text])))
S:15334 );
S:28518 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_order_payments TO anon;
S:28519 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_order_payments TO authenticated;
S:28520 GRANT ALL ON TABLE public.ad_order_payments TO service_role;
S:23183 CREATE POLICY ad_order_payments_read ON public.ad_order_payments FOR SELECT TO authenticated USING ((( SELECT public.is_admin() AS is_admin) OR (EXISTS ( SELECT 1
S:23184    FROM public.ad_orders o
S:23185   WHERE ((o.id = ad_order_payments.order_id) AND (o.vendor_id = public.own_vendor_id()))))));
S:23177 ALTER TABLE public.ad_order_payments ENABLE ROW LEVEL SECURITY;
```

## public.ad_placements

```sql
S:15353 CREATE TABLE public.ad_placements (
S:15354     code text NOT NULL,
S:15355     kind text NOT NULL,
S:15356     name_ar text NOT NULL,
S:15357     name_en text NOT NULL,
S:15358     desc_ar text DEFAULT ''::text NOT NULL,
S:15359     desc_en text DEFAULT ''::text NOT NULL,
S:15360     needs_product boolean DEFAULT false NOT NULL,
S:15361     needs_image boolean DEFAULT false NOT NULL,
S:15362     sort integer DEFAULT 0 NOT NULL,
S:15363     is_active boolean DEFAULT true NOT NULL,
S:15364     CONSTRAINT ad_placements_kind_check CHECK ((kind = ANY (ARRAY['banner'::text, 'featured'::text, 'popup'::text, 'product_page'::text, 'store'::text, 'campaign'::text, 'service'::text])))
S:15365 );
S:28536 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_placements TO anon;
S:28537 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.ad_placements TO authenticated;
S:28538 GRANT ALL ON TABLE public.ad_placements TO service_role;
S:23231 CREATE POLICY ad_placements_read ON public.ad_placements FOR SELECT USING (true);
S:23225 ALTER TABLE public.ad_placements ENABLE ROW LEVEL SECURITY;
```

## public.app_error_logs

```sql
S:15372 CREATE TABLE public.app_error_logs (
S:15373     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15374     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15375     route text NOT NULL,
S:15376     method text NOT NULL,
S:15377     status integer NOT NULL,
S:15378     code text NOT NULL,
S:15379     message text NOT NULL,
S:15380     user_id uuid,
S:15381     request_id uuid NOT NULL,
S:15382     CONSTRAINT app_error_logs_message_check CHECK ((length(message) <= 500))
S:15383 );
S:28545 GRANT ALL ON TABLE public.app_error_logs TO service_role;
S:28546 GRANT SELECT ON TABLE public.app_error_logs TO authenticated;
S:23251 CREATE POLICY app_errors_admin_read ON public.app_error_logs FOR SELECT TO authenticated USING ((public.is_admin() OR public.has_permission('settings.view'::text)));
S:23245 ALTER TABLE public.app_error_logs ENABLE ROW LEVEL SECURITY;
```

## public.areas

```sql
S:15390 CREATE TABLE public.areas (
S:15391     id bigint NOT NULL,
S:15392     governorate_id smallint NOT NULL,
S:15393     name_ar text NOT NULL,
S:15394     name_en text NOT NULL,
S:15395     pickup_fee_piastres integer DEFAULT 0 NOT NULL,
S:15396     is_active boolean DEFAULT true NOT NULL,
S:15397     sort integer DEFAULT 0 NOT NULL,
S:15398     CONSTRAINT areas_pickup_fee_piastres_check CHECK ((pickup_fee_piastres >= 0))
S:15399 );
S:28553 GRANT ALL ON TABLE public.areas TO service_role;
S:28554 GRANT SELECT ON TABLE public.areas TO anon;
S:28555 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.areas TO authenticated;
S:23264 CREATE POLICY areas_read_active ON public.areas FOR SELECT TO anon USING (is_active);
S:23271 CREATE POLICY areas_read_all ON public.areas FOR SELECT TO authenticated USING (true);
S:23278 CREATE POLICY areas_write_admin ON public.areas TO authenticated USING (( SELECT public.has_permission('zones.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('zones.manage'::text) AS has_permission));
S:23258 ALTER TABLE public.areas ENABLE ROW LEVEL SECURITY;
```

## public.attribute_defs

```sql
S:15420 CREATE TABLE public.attribute_defs (
S:15421     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15422     category_id uuid,
S:15423     code text NOT NULL,
S:15424     type text NOT NULL,
S:15425     unit text DEFAULT ''::text NOT NULL,
S:15426     is_required boolean DEFAULT false NOT NULL,
S:15427     is_filterable boolean DEFAULT false NOT NULL,
S:15428     is_variant_axis boolean DEFAULT false NOT NULL,
S:15429     sort integer DEFAULT 0 NOT NULL,
S:15430     deleted_at timestamp with time zone,
S:15431     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15432     label_ar text,
S:15433     label_en text,
S:15434     is_multi boolean DEFAULT false NOT NULL,
S:15435     CONSTRAINT attribute_defs_axis_type CHECK (((NOT is_variant_axis) OR (type = ANY (ARRAY['enum'::text, 'color'::text, 'bool'::text])))),
S:15436     CONSTRAINT attribute_defs_code_check CHECK ((code ~ '^[a-z0-9_]{2,40}$'::text)),
S:15437     CONSTRAINT attribute_defs_type_check CHECK ((type = ANY (ARRAY['text'::text, 'number'::text, 'bool'::text, 'enum'::text, 'color'::text])))
S:15438 );
S:28571 GRANT ALL ON TABLE public.attribute_defs TO service_role;
S:28572 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attribute_defs TO authenticated;
S:28573 GRANT SELECT ON TABLE public.attribute_defs TO anon;
S:23291 CREATE POLICY attribute_defs_read ON public.attribute_defs FOR SELECT TO authenticated USING (((deleted_at IS NULL) OR ( SELECT public.has_catalog('attributes'::text) AS has_catalog)));
S:23298 CREATE POLICY attribute_defs_read_anon ON public.attribute_defs FOR SELECT TO anon USING ((deleted_at IS NULL));
S:23305 CREATE POLICY attribute_defs_write_admin ON public.attribute_defs TO authenticated USING (( SELECT public.has_catalog('attributes'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('attributes'::text) AS has_catalog));
S:23285 ALTER TABLE public.attribute_defs ENABLE ROW LEVEL SECURITY;
```

## public.audit_logs

```sql
S:15459 CREATE TABLE public.audit_logs (
S:15460     id bigint NOT NULL,
S:15461     actor uuid,
S:15462     action text NOT NULL,
S:15463     entity text NOT NULL,
S:15464     entity_id text,
S:15465     before jsonb,
S:15466     after jsonb,
S:15467     ip_address inet,
S:15468     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15469 );
S:15470 
S:15471 ALTER TABLE ONLY public.audit_logs FORCE ROW LEVEL SECURITY;
S:28580 GRANT ALL ON TABLE public.audit_logs TO service_role;
S:28581 GRANT SELECT ON TABLE public.audit_logs TO authenticated;
S:23345 CREATE POLICY audit_read_admin ON public.audit_logs FOR SELECT TO authenticated USING (( SELECT public.has_permission('logs.view'::text) AS has_permission));
S:23339 ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
```

## public.auth_email_deliveries

```sql
S:15492 CREATE TABLE public.auth_email_deliveries (
S:15493     id text NOT NULL,
S:15494     status text NOT NULL,
S:15495     payload text,
S:15496     attempts integer DEFAULT 0 NOT NULL,
S:15497     next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
S:15498     expires_at timestamp with time zone DEFAULT (now() + '01:00:00'::interval) NOT NULL,
S:15499     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15500     CONSTRAINT auth_email_deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text])))
S:15501 );
S:28597 GRANT ALL ON TABLE public.auth_email_deliveries TO service_role;
S:23352 ALTER TABLE public.auth_email_deliveries ENABLE ROW LEVEL SECURITY;
```

## public.badges

```sql
S:15508 CREATE TABLE public.badges (
S:15509     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15510     name_ar text NOT NULL,
S:15511     name_en text NOT NULL,
S:15512     description_ar text DEFAULT ''::text NOT NULL,
S:15513     description_en text DEFAULT ''::text NOT NULL,
S:15514     icon text DEFAULT 'award'::text NOT NULL,
S:15515     color text DEFAULT '#C8102E'::text NOT NULL,
S:15516     sort integer DEFAULT 0 NOT NULL,
S:15517     is_active boolean DEFAULT true NOT NULL,
S:15518     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15519     CONSTRAINT badges_color_check CHECK ((color ~ '^#[0-9A-Fa-f]{6}$'::text))
S:15520 );
S:28604 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.badges TO anon;
S:28605 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.badges TO authenticated;
S:28606 GRANT ALL ON TABLE public.badges TO service_role;
S:23364 CREATE POLICY badges_admin_write ON public.badges TO authenticated USING (( SELECT public.has_permission('badges.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('badges.manage'::text) AS has_permission));
S:23371 CREATE POLICY badges_read ON public.badges FOR SELECT TO authenticated, anon USING ((is_active OR ( SELECT public.has_permission('badges.manage'::text) AS has_permission)));
S:23358 ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;
```

## public.banners

```sql
S:15527 CREATE TABLE public.banners (
S:15528     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15529     title_ar text DEFAULT ''::text NOT NULL,
S:15530     title_en text DEFAULT ''::text NOT NULL,
S:15531     image_path text NOT NULL,
S:15532     link_url text DEFAULT ''::text NOT NULL,
S:15533     "position" integer DEFAULT 0 NOT NULL,
S:15534     is_active boolean DEFAULT true NOT NULL,
S:15535     starts_at timestamp with time zone,
S:15536     ends_at timestamp with time zone,
S:15537     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15538     placement text DEFAULT 'hero'::text NOT NULL,
S:15539     vendor_id uuid,
S:15540     category_id uuid,
S:15541     CONSTRAINT banners_placement_check CHECK ((placement = ANY (ARRAY['hero'::text, 'after_brands'::text, 'after_categories'::text, 'after_best'::text, 'after_best_selling'::text, 'after_top_rated'::text, 'after_vendors'::text, 'after_recent'::text, 'bottom'::text, 'category'::text, 'product_page'::text])))
S:15542 );
S:28613 GRANT ALL ON TABLE public.banners TO service_role;
S:28614 GRANT SELECT ON TABLE public.banners TO anon;
S:28615 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.banners TO authenticated;
S:23384 CREATE POLICY banners_read ON public.banners FOR SELECT TO authenticated, anon USING ((is_active AND ((starts_at IS NULL) OR (starts_at <= now())) AND ((ends_at IS NULL) OR (ends_at > now()))));
S:23391 CREATE POLICY banners_write_admin ON public.banners TO authenticated USING (( SELECT public.has_permission('banners.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('banners.manage'::text) AS has_permission));
S:23378 ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;
```

## public.blog_categories

```sql
S:15549 CREATE TABLE public.blog_categories (
S:15550     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15551     name_ar text NOT NULL,
S:15552     name_en text NOT NULL,
S:15553     slug_ar text NOT NULL,
S:15554     slug_en text NOT NULL,
S:15555     sort integer DEFAULT 0 NOT NULL,
S:15556     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15557 );
S:28622 GRANT ALL ON TABLE public.blog_categories TO authenticated;
S:28623 GRANT ALL ON TABLE public.blog_categories TO service_role;
S:28624 GRANT SELECT ON TABLE public.blog_categories TO anon;
S:23404 CREATE POLICY blog_categories_admin_all ON public.blog_categories TO authenticated USING (( SELECT public.has_permission('blog.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('blog.manage'::text) AS has_permission));
S:23411 CREATE POLICY blog_categories_read ON public.blog_categories FOR SELECT USING (true);
S:23398 ALTER TABLE public.blog_categories ENABLE ROW LEVEL SECURITY;
```

## public.blog_posts

```sql
S:15564 CREATE TABLE public.blog_posts (
S:15565     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15566     author uuid,
S:15567     title_ar text DEFAULT ''::text NOT NULL,
S:15568     title_en text DEFAULT ''::text NOT NULL,
S:15569     slug_ar text NOT NULL,
S:15570     slug_en text NOT NULL,
S:15571     excerpt_ar text DEFAULT ''::text NOT NULL,
S:15572     excerpt_en text DEFAULT ''::text NOT NULL,
S:15573     content_ar text DEFAULT ''::text NOT NULL,
S:15574     content_en text DEFAULT ''::text NOT NULL,
S:15575     cover_path text,
S:15576     category_id uuid,
S:15577     seo_title_ar text DEFAULT ''::text NOT NULL,
S:15578     seo_title_en text DEFAULT ''::text NOT NULL,
S:15579     seo_desc_ar text DEFAULT ''::text NOT NULL,
S:15580     seo_desc_en text DEFAULT ''::text NOT NULL,
S:15581     status text DEFAULT 'draft'::text NOT NULL,
S:15582     published_at timestamp with time zone,
S:15583     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15584     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15585     feature_on_sell boolean DEFAULT false NOT NULL,
S:15586     CONSTRAINT blog_posts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))
S:15587 );
S:28631 GRANT ALL ON TABLE public.blog_posts TO authenticated;
S:28632 GRANT ALL ON TABLE public.blog_posts TO service_role;
S:28633 GRANT SELECT ON TABLE public.blog_posts TO anon;
S:23424 CREATE POLICY blog_posts_admin_all ON public.blog_posts TO authenticated USING (( SELECT public.has_permission('blog.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('blog.manage'::text) AS has_permission));
S:23431 CREATE POLICY blog_posts_read ON public.blog_posts FOR SELECT USING (((status = 'published'::text) OR ( SELECT public.has_permission('blog.manage'::text) AS has_permission)));
S:23418 ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
```

## public.brand_categories

```sql
S:15594 CREATE TABLE public.brand_categories (
S:15595     brand_id uuid NOT NULL,
S:15596     category_id uuid NOT NULL,
S:15597     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15598 );
S:28640 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.brand_categories TO anon;
S:28641 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.brand_categories TO authenticated;
S:28642 GRANT ALL ON TABLE public.brand_categories TO service_role;
S:23444 CREATE POLICY brand_categories_read ON public.brand_categories FOR SELECT TO authenticated, anon USING (true);
S:23451 CREATE POLICY brand_categories_write ON public.brand_categories TO authenticated USING (( SELECT public.has_catalog('brands'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('brands'::text) AS has_catalog));
S:23438 ALTER TABLE public.brand_categories ENABLE ROW LEVEL SECURITY;
```

## public.cart_items

```sql
S:15605 CREATE TABLE public.cart_items (
S:15606     user_id uuid NOT NULL,
S:15607     variant_id uuid NOT NULL,
S:15608     product_id uuid NOT NULL,
S:15609     qty integer DEFAULT 1 NOT NULL,
S:15610     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15611     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15612     CONSTRAINT cart_items_qty_check CHECK ((qty > 0))
S:15613 );
S:28649 GRANT ALL ON TABLE public.cart_items TO service_role;
S:28650 GRANT SELECT,DELETE ON TABLE public.cart_items TO authenticated;
S:23499 CREATE POLICY cart_delete_own ON public.cart_items FOR DELETE TO authenticated USING ((user_id = auth.uid()));
S:23512 CREATE POLICY cart_select_own ON public.cart_items FOR SELECT TO authenticated USING ((user_id = auth.uid()));
S:23506 ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
```

## public.category_attributes

```sql
S:15620 CREATE TABLE public.category_attributes (
S:15621     category_id uuid NOT NULL,
S:15622     attribute_id uuid NOT NULL,
S:15623     sort integer DEFAULT 0 NOT NULL,
S:15624     allowed_option_ids uuid[],
S:15625     is_required boolean DEFAULT false NOT NULL
S:15626 );
S:28657 GRANT ALL ON TABLE public.category_attributes TO service_role;
S:28658 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.category_attributes TO authenticated;
S:23552 CREATE POLICY category_attributes_read ON public.category_attributes FOR SELECT TO authenticated USING (true);
S:23559 CREATE POLICY category_attributes_write_admin ON public.category_attributes TO authenticated USING ((( SELECT public.has_catalog('attributes'::text) AS has_catalog) OR ( SELECT public.has_catalog('categories'::text) AS has_catalog))) WITH CHECK ((( SELECT public.has_catalog('attributes'::text) AS has_catalog) OR ( SELECT public.has_catalog('categories'::text) AS has_catalog)));
S:23546 ALTER TABLE public.category_attributes ENABLE ROW LEVEL SECURITY;
```

## public.category_commissions

```sql
S:15640 CREATE TABLE public.category_commissions (
S:15641     category_id uuid NOT NULL,
S:15642     percent numeric(5,2) NOT NULL,
S:15643     updated_by uuid,
S:15644     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15645     CONSTRAINT category_commissions_percent_check CHECK (((percent >= (0)::numeric) AND (percent <= (100)::numeric)))
S:15646 );
S:28665 GRANT ALL ON TABLE public.category_commissions TO authenticated;
S:28666 GRANT ALL ON TABLE public.category_commissions TO service_role;
S:23572 CREATE POLICY commissions_admin_read ON public.category_commissions FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:23579 CREATE POLICY commissions_admin_write ON public.category_commissions TO authenticated USING (( SELECT public.is_admin() AS is_admin)) WITH CHECK (( SELECT public.is_admin() AS is_admin));
S:23566 ALTER TABLE public.category_commissions ENABLE ROW LEVEL SECURITY;
```

## public.contact_messages

```sql
S:15653 CREATE TABLE public.contact_messages (
S:15654     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15655     name text NOT NULL,
S:15656     email text NOT NULL,
S:15657     phone text DEFAULT ''::text NOT NULL,
S:15658     subject text NOT NULL,
S:15659     message text NOT NULL,
S:15660     handled_at timestamp with time zone,
S:15661     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15662     kind text DEFAULT 'customer'::text NOT NULL,
S:15663     user_id uuid,
S:15664     topic text DEFAULT ''::text NOT NULL,
S:15665     order_number text DEFAULT ''::text NOT NULL,
S:15666     store_name text DEFAULT ''::text NOT NULL,
S:15667     attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
S:15668     status text DEFAULT 'new'::text NOT NULL,
S:15669     last_reply_at timestamp with time zone,
S:15670     email_status text,
S:15671     locale text,
S:15672     CONSTRAINT contact_messages_kind_check CHECK ((kind = ANY (ARRAY['customer'::text, 'vendor'::text]))),
S:15673     CONSTRAINT contact_messages_locale_check CHECK ((locale = ANY (ARRAY['ar'::text, 'en'::text]))),
S:15674     CONSTRAINT contact_messages_status_check CHECK ((status = ANY (ARRAY['new'::text, 'open'::text, 'replied'::text, 'closed'::text])))
S:15675 );
S:28673 GRANT ALL ON TABLE public.contact_messages TO service_role;
S:28674 GRANT INSERT ON TABLE public.contact_messages TO anon;
S:28675 GRANT SELECT,INSERT,UPDATE ON TABLE public.contact_messages TO authenticated;
S:23586 CREATE POLICY contact_admin_read ON public.contact_messages FOR SELECT TO authenticated USING (( SELECT public.has_permission('contact.manage'::text) AS has_permission));
S:23593 CREATE POLICY contact_admin_update ON public.contact_messages FOR UPDATE TO authenticated USING (( SELECT public.has_permission('contact.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('contact.manage'::text) AS has_permission));
S:23600 CREATE POLICY contact_insert ON public.contact_messages FOR INSERT TO authenticated, anon WITH CHECK (true);
S:23607 ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
```

## public.contact_replies

```sql
S:15682 CREATE TABLE public.contact_replies (
S:15683     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15684     message_id uuid NOT NULL,
S:15685     author_id uuid,
S:15686     body text NOT NULL,
S:15687     email_status text,
S:15688     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15689 );
S:28682 GRANT SELECT,INSERT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.contact_replies TO authenticated;
S:28683 GRANT ALL ON TABLE public.contact_replies TO service_role;
S:23619 CREATE POLICY contact_replies_rw ON public.contact_replies TO authenticated USING (( SELECT public.has_permission('contact.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('contact.manage'::text) AS has_permission));
S:23613 ALTER TABLE public.contact_replies ENABLE ROW LEVEL SECURITY;
```

## public.coupon_redemptions

```sql
S:15696 CREATE TABLE public.coupon_redemptions (
S:15697     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15698     coupon_id uuid NOT NULL,
S:15699     user_id uuid NOT NULL,
S:15700     order_id uuid,
S:15701     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15702 );
S:28690 GRANT ALL ON TABLE public.coupon_redemptions TO service_role;
S:28691 GRANT SELECT ON TABLE public.coupon_redemptions TO authenticated;
S:23632 CREATE POLICY coupon_redemptions_admin_read ON public.coupon_redemptions FOR SELECT TO authenticated USING (( SELECT public.has_permission('coupons.manage'::text) AS has_permission));
S:23626 ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;
```

## public.coupon_scopes

```sql
S:15709 CREATE TABLE public.coupon_scopes (
S:15710     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15711     coupon_id uuid NOT NULL,
S:15712     mode text NOT NULL,
S:15713     scope text NOT NULL,
S:15714     ref_id uuid NOT NULL,
S:15715     CONSTRAINT coupon_scopes_mode_check CHECK ((mode = ANY (ARRAY['include'::text, 'exclude'::text]))),
S:15716     CONSTRAINT coupon_scopes_scope_check CHECK ((scope = ANY (ARRAY['vendor'::text, 'category'::text, 'brand'::text, 'product'::text])))
S:15717 );
S:28698 GRANT ALL ON TABLE public.coupon_scopes TO service_role;
S:28699 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.coupon_scopes TO authenticated;
S:23645 CREATE POLICY coupon_scopes_admin_all ON public.coupon_scopes TO authenticated USING (( SELECT public.has_permission('coupons.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('coupons.manage'::text) AS has_permission));
S:23639 ALTER TABLE public.coupon_scopes ENABLE ROW LEVEL SECURITY;
```

## public.coupons

```sql
S:15724 CREATE TABLE public.coupons (
S:15725     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15726     code text NOT NULL,
S:15727     type text NOT NULL,
S:15728     value integer NOT NULL,
S:15729     free_shipping boolean DEFAULT false NOT NULL,
S:15730     min_subtotal_piastres integer DEFAULT 0 NOT NULL,
S:15731     max_discount_piastres integer,
S:15732     max_uses_total integer,
S:15733     max_uses_per_user integer,
S:15734     exclude_sale_items boolean DEFAULT false NOT NULL,
S:15735     status text DEFAULT 'active'::text NOT NULL,
S:15736     starts_at timestamp with time zone,
S:15737     ends_at timestamp with time zone,
S:15738     created_by uuid,
S:15739     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15740     stackable boolean DEFAULT false NOT NULL,
S:15741     pairs_with text,
S:15742     CONSTRAINT coupons_max_discount_piastres_check CHECK (((max_discount_piastres IS NULL) OR (max_discount_piastres > 0))),
S:15743     CONSTRAINT coupons_max_uses_per_user_check CHECK (((max_uses_per_user IS NULL) OR (max_uses_per_user > 0))),
S:15744     CONSTRAINT coupons_max_uses_total_check CHECK (((max_uses_total IS NULL) OR (max_uses_total > 0))),
S:15745     CONSTRAINT coupons_min_subtotal_piastres_check CHECK ((min_subtotal_piastres >= 0)),
S:15746     CONSTRAINT coupons_status_check CHECK ((status = ANY (ARRAY['active'::text, 'expired'::text, 'disabled'::text]))),
S:15747     CONSTRAINT coupons_type_check CHECK ((type = ANY (ARRAY['percent'::text, 'fixed'::text, 'commission_percent'::text]))),
S:15748     CONSTRAINT coupons_value_check CHECK ((value > 0))
S:15749 );
S:28706 GRANT ALL ON TABLE public.coupons TO service_role;
S:28707 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.coupons TO authenticated;
S:23658 CREATE POLICY coupons_admin_all ON public.coupons TO authenticated USING (( SELECT public.has_permission('coupons.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('coupons.manage'::text) AS has_permission));
S:23652 ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
```

## public.customer_wallet_gifts

```sql
S:15756 CREATE TABLE public.customer_wallet_gifts (
S:15757     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15758     user_id uuid NOT NULL,
S:15759     amount_piastres bigint NOT NULL,
S:15760     remaining_piastres bigint NOT NULL,
S:15761     expires_at timestamp with time zone NOT NULL,
S:15762     reason text NOT NULL,
S:15763     status text DEFAULT 'active'::text NOT NULL,
S:15764     expiry_notified_at timestamp with time zone,
S:15765     created_by uuid,
S:15766     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15767     op_id uuid,
S:15768     CONSTRAINT customer_wallet_gifts_amount_piastres_check CHECK ((amount_piastres > 0)),
S:15769     CONSTRAINT customer_wallet_gifts_remaining_piastres_check CHECK ((remaining_piastres >= 0)),
S:15770     CONSTRAINT customer_wallet_gifts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'used'::text, 'expired'::text])))
S:15771 );
S:28714 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.customer_wallet_gifts TO authenticated;
S:28715 GRANT ALL ON TABLE public.customer_wallet_gifts TO service_role;
S:23665 CREATE POLICY customer_gifts_own_read ON public.customer_wallet_gifts FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('refunds.view'::text) AS has_permission)));
S:23672 ALTER TABLE public.customer_wallet_gifts ENABLE ROW LEVEL SECURITY;
```

## public.customer_wallet_transactions

```sql
S:15778 CREATE TABLE public.customer_wallet_transactions (
S:15779     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15780     user_id uuid NOT NULL,
S:15781     bucket text NOT NULL,
S:15782     type text NOT NULL,
S:15783     amount_piastres bigint NOT NULL,
S:15784     reference text NOT NULL,
S:15785     order_id uuid,
S:15786     refund_request_id uuid,
S:15787     gift_id uuid,
S:15788     reason text,
S:15789     meta jsonb DEFAULT '{}'::jsonb NOT NULL,
S:15790     created_by uuid,
S:15791     created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
S:15792     CONSTRAINT customer_wallet_transactions_amount_piastres_check CHECK ((amount_piastres <> 0)),
S:15793     CONSTRAINT customer_wallet_transactions_bucket_check CHECK ((bucket = ANY (ARRAY['refund'::text, 'gift'::text]))),
S:15794     CONSTRAINT customer_wallet_transactions_type_check CHECK ((type = ANY (ARRAY['refund_credit'::text, 'exchange_credit'::text, 'cancel_credit'::text, 'order_payment'::text, 'order_payment_reversal'::text, 'gift_credit'::text, 'gift_expiry'::text, 'admin_credit'::text, 'admin_debit'::text]))),
S:15795     CONSTRAINT customer_wallet_tx_admin_needs_reason CHECK (((type <> ALL (ARRAY['admin_credit'::text, 'admin_debit'::text])) OR (length(TRIM(BOTH FROM COALESCE(reason, ''::text))) > 0))),
S:15796     CONSTRAINT customer_wallet_tx_debit_needs_reason CHECK (((amount_piastres > 0) OR (length(TRIM(BOTH FROM COALESCE(reason, ''::text))) > 0)))
S:15797 );
S:28722 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.customer_wallet_transactions TO authenticated;
S:28723 GRANT ALL ON TABLE public.customer_wallet_transactions TO service_role;
S:23684 CREATE POLICY customer_wallet_tx_own_read ON public.customer_wallet_transactions FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('refunds.view'::text) AS has_permission)));
S:23678 ALTER TABLE public.customer_wallet_transactions ENABLE ROW LEVEL SECURITY;
```

## public.customer_wallets

```sql
S:15804 CREATE TABLE public.customer_wallets (
S:15805     user_id uuid NOT NULL,
S:15806     refund_piastres bigint DEFAULT 0 NOT NULL,
S:15807     gift_piastres bigint DEFAULT 0 NOT NULL,
S:15808     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15809     CONSTRAINT customer_wallets_gift_piastres_check CHECK ((gift_piastres >= 0)),
S:15810     CONSTRAINT customer_wallets_refund_piastres_check CHECK ((refund_piastres >= 0))
S:15811 );
S:28730 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.customer_wallets TO authenticated;
S:28731 GRANT ALL ON TABLE public.customer_wallets TO service_role;
S:23697 CREATE POLICY customer_wallets_own_read ON public.customer_wallets FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('refunds.view'::text) AS has_permission)));
S:23691 ALTER TABLE public.customer_wallets ENABLE ROW LEVEL SECURITY;
```

## public.email_logs

```sql
S:15818 CREATE TABLE public.email_logs (
S:15819     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15820     to_email text NOT NULL,
S:15821     template text NOT NULL,
S:15822     provider text DEFAULT 'resend'::text NOT NULL,
S:15823     status text NOT NULL,
S:15824     error text,
S:15825     message_id text,
S:15826     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15827     CONSTRAINT email_logs_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text, 'queued'::text, 'not_configured'::text])))
S:15828 );
S:15829 
S:15830 ALTER TABLE ONLY public.email_logs FORCE ROW LEVEL SECURITY;
S:28738 GRANT ALL ON TABLE public.email_logs TO service_role;
S:23719 CREATE POLICY email_logs_admin ON public.email_logs FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:23713 ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
```

## public.email_template_versions

```sql
S:15837 CREATE TABLE public.email_template_versions (
S:15838     template_key text NOT NULL,
S:15839     version integer NOT NULL,
S:15840     snapshot jsonb NOT NULL,
S:15841     published_at timestamp with time zone DEFAULT now() NOT NULL,
S:15842     published_by uuid
S:15843 );
S:28745 GRANT ALL ON TABLE public.email_template_versions TO service_role;
S:23726 ALTER TABLE public.email_template_versions ENABLE ROW LEVEL SECURITY;
```

## public.email_templates

```sql
S:15850 CREATE TABLE public.email_templates (
S:15851     key text NOT NULL,
S:15852     subject_ar text NOT NULL,
S:15853     subject_en text NOT NULL,
S:15854     html_ar text NOT NULL,
S:15855     html_en text NOT NULL,
S:15856     variables jsonb DEFAULT '[]'::jsonb NOT NULL,
S:15857     updated_by uuid,
S:15858     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:15859     version integer DEFAULT 1 NOT NULL,
S:15860     name_ar text DEFAULT ''::text NOT NULL,
S:15861     name_en text DEFAULT ''::text NOT NULL,
S:15862     scope text DEFAULT 'both'::text NOT NULL,
S:15863     is_active boolean DEFAULT true NOT NULL,
S:15864     audience text DEFAULT 'all'::text NOT NULL,
S:15865     content_ar jsonb,
S:15866     content_en jsonb,
S:15867     draft_content jsonb,
S:15868     revision integer DEFAULT 1 NOT NULL,
S:15869     draft_updated_at timestamp with time zone,
S:15870     CONSTRAINT email_templates_scope_check CHECK ((scope = ANY (ARRAY['ar'::text, 'en'::text, 'both'::text])))
S:15871 );
S:28752 GRANT ALL ON TABLE public.email_templates TO service_role;
S:23738 CREATE POLICY email_templates_admin ON public.email_templates FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:23732 ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
```

## public.governorates

```sql
S:15885 CREATE TABLE public.governorates (
S:15886     id smallint NOT NULL,
S:15887     name_ar text NOT NULL,
S:15888     name_en text NOT NULL,
S:15889     shipping_fee_piastres integer DEFAULT 0 NOT NULL,
S:15890     is_active boolean DEFAULT true NOT NULL,
S:15891     sort integer DEFAULT 0 NOT NULL,
S:15892     CONSTRAINT governorates_shipping_fee_piastres_check CHECK ((shipping_fee_piastres >= 0))
S:15893 );
S:28759 GRANT ALL ON TABLE public.governorates TO service_role;
S:28760 GRANT SELECT ON TABLE public.governorates TO anon;
S:28761 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.governorates TO authenticated;
S:23797 CREATE POLICY governorates_read_active ON public.governorates FOR SELECT TO anon USING (is_active);
S:23804 CREATE POLICY governorates_read_all ON public.governorates FOR SELECT TO authenticated USING (true);
S:23811 CREATE POLICY governorates_write_admin ON public.governorates TO authenticated USING (( SELECT public.has_permission('zones.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('zones.manage'::text) AS has_permission));
S:23791 ALTER TABLE public.governorates ENABLE ROW LEVEL SECURITY;
```

## public.import_batches

```sql
S:15900 CREATE TABLE public.import_batches (
S:15901     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15902     batch_no bigint NOT NULL,
S:15903     dataset text NOT NULL,
S:15904     source_files jsonb DEFAULT '[]'::jsonb NOT NULL,
S:15905     status text DEFAULT 'staged'::text NOT NULL,
S:15906     staged_rows integer DEFAULT 0 NOT NULL,
S:15907     rejected_rows integer DEFAULT 0 NOT NULL,
S:15908     published_rows integer DEFAULT 0 NOT NULL,
S:15909     dry_run boolean DEFAULT false NOT NULL,
S:15910     notes text DEFAULT ''::text NOT NULL,
S:15911     created_by uuid,
S:15912     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:15913     finished_at timestamp with time zone,
S:15914     CONSTRAINT import_batches_status_check CHECK ((status = ANY (ARRAY['staged'::text, 'published'::text, 'rolled_back'::text])))
S:15915 );
S:28768 GRANT ALL ON TABLE public.import_batches TO authenticated;
S:28769 GRANT ALL ON TABLE public.import_batches TO service_role;
S:23844 CREATE POLICY import_batches_admin_read ON public.import_batches FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:23838 ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
```

## public.import_rejects

```sql
S:15936 CREATE TABLE public.import_rejects (
S:15937     id bigint NOT NULL,
S:15938     batch_id uuid NOT NULL,
S:15939     dataset text NOT NULL,
S:15940     src_row integer NOT NULL,
S:15941     reason text NOT NULL,
S:15942     payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:15943     created_at timestamp with time zone DEFAULT now() NOT NULL
S:15944 );
S:28785 GRANT ALL ON TABLE public.import_rejects TO authenticated;
S:28786 GRANT ALL ON TABLE public.import_rejects TO service_role;
S:23857 CREATE POLICY import_rejects_admin_read ON public.import_rejects FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:23851 ALTER TABLE public.import_rejects ENABLE ROW LEVEL SECURITY;
```

## public.legal_acceptances

```sql
S:15965 CREATE TABLE public.legal_acceptances (
S:15966     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15967     user_id uuid NOT NULL,
S:15968     vendor_id uuid,
S:15969     document_id uuid NOT NULL,
S:15970     kind text NOT NULL,
S:15971     version text NOT NULL,
S:15972     context text NOT NULL,
S:15973     signature text,
S:15974     ip text,
S:15975     user_agent text,
S:15976     accepted_at timestamp with time zone DEFAULT now() NOT NULL,
S:15977     CONSTRAINT legal_acceptances_context_check CHECK ((context = ANY (ARRAY['signup'::text, 'gate'::text, 'vendor_onboarding'::text, 'backfill'::text, 'admin_created'::text]))),
S:15978     CONSTRAINT legal_acceptances_kind_check CHECK ((kind = ANY (ARRAY['terms'::text, 'seller_agreement'::text])))
S:15979 );
S:28802 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.legal_acceptances TO anon;
S:28803 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.legal_acceptances TO authenticated;
S:28804 GRANT ALL ON TABLE public.legal_acceptances TO service_role;
S:23879 CREATE POLICY legal_acceptances_read ON public.legal_acceptances FOR SELECT USING (((user_id = auth.uid()) OR (( SELECT public.has_permission('users.view'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission))));
S:23873 ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;
```

## public.legal_documents

```sql
S:15986 CREATE TABLE public.legal_documents (
S:15987     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:15988     kind text NOT NULL,
S:15989     version text NOT NULL,
S:15990     title_ar text NOT NULL,
S:15991     title_en text NOT NULL,
S:15992     body jsonb NOT NULL,
S:15993     content_hash text NOT NULL,
S:15994     is_current boolean DEFAULT false NOT NULL,
S:15995     effective_at timestamp with time zone DEFAULT now() NOT NULL,
S:15996     source_file text,
S:15997     notes text,
S:15998     published_by uuid,
S:15999     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16000     CONSTRAINT legal_body_shape CHECK (((jsonb_typeof((body -> 'sections'::text)) = 'array'::text) AND (jsonb_array_length((body -> 'sections'::text)) > 0))),
S:16001     CONSTRAINT legal_documents_kind_check CHECK ((kind = ANY (ARRAY['terms'::text, 'seller_agreement'::text]))),
S:16002     CONSTRAINT legal_documents_version_check CHECK ((version ~ '^[0-9A-Za-z.\-]{1,20}$'::text))
S:16003 );
S:28811 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.legal_documents TO anon;
S:28812 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.legal_documents TO authenticated;
S:28813 GRANT ALL ON TABLE public.legal_documents TO service_role;
S:23892 CREATE POLICY legal_documents_read ON public.legal_documents FOR SELECT USING (true);
S:23886 ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;
```

## public.level_reward_grants

```sql
S:16010 CREATE TABLE public.level_reward_grants (
S:16011     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16012     vendor_id uuid NOT NULL,
S:16013     level_id uuid NOT NULL,
S:16014     reward_id uuid,
S:16015     campaign_id uuid,
S:16016     granted_at timestamp with time zone DEFAULT now() NOT NULL
S:16017 );
S:28820 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.level_reward_grants TO anon;
S:28821 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.level_reward_grants TO authenticated;
S:28822 GRANT ALL ON TABLE public.level_reward_grants TO service_role;
S:23914 CREATE POLICY level_reward_grants_read ON public.level_reward_grants FOR SELECT TO authenticated USING ((( SELECT public.has_permission('levels.manage'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id())));
S:23908 ALTER TABLE public.level_reward_grants ENABLE ROW LEVEL SECURITY;
```

## public.level_rewards

```sql
S:16024 CREATE TABLE public.level_rewards (
S:16025     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16026     level_id uuid NOT NULL,
S:16027     reward_type text NOT NULL,
S:16028     ad_package_id uuid,
S:16029     featured_count integer,
S:16030     commission_reduction numeric(5,2),
S:16031     sort integer DEFAULT 0 NOT NULL,
S:16032     CONSTRAINT level_rewards_fields_check CHECK ((((reward_type = 'ad_package'::text) AND (ad_package_id IS NOT NULL)) OR ((reward_type = 'featured_products'::text) AND ((featured_count >= 1) AND (featured_count <= 50))) OR ((reward_type = 'commission_reduction'::text) AND (commission_reduction > (0)::numeric) AND (commission_reduction <= (100)::numeric)))),
S:16033     CONSTRAINT level_rewards_type_check CHECK ((reward_type = ANY (ARRAY['ad_package'::text, 'featured_products'::text, 'commission_reduction'::text])))
S:16034 );
S:28829 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.level_rewards TO anon;
S:28830 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.level_rewards TO authenticated;
S:28831 GRANT ALL ON TABLE public.level_rewards TO service_role;
S:23927 CREATE POLICY level_rewards_admin_write ON public.level_rewards TO authenticated USING (( SELECT public.has_permission('levels.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('levels.manage'::text) AS has_permission));
S:23934 CREATE POLICY level_rewards_read ON public.level_rewards FOR SELECT TO authenticated, anon USING (true);
S:23921 ALTER TABLE public.level_rewards ENABLE ROW LEVEL SECURITY;
```

## public.media_cleanup_runs

```sql
S:16041 CREATE TABLE public.media_cleanup_runs (
S:16042     id bigint NOT NULL,
S:16043     ran_at timestamp with time zone DEFAULT now() NOT NULL,
S:16044     days integer NOT NULL,
S:16045     candidates integer DEFAULT 0 NOT NULL,
S:16046     deleted integer DEFAULT 0 NOT NULL,
S:16047     freed_bytes bigint DEFAULT 0 NOT NULL,
S:16048     failed integer DEFAULT 0 NOT NULL,
S:16049     detail jsonb DEFAULT '{}'::jsonb NOT NULL
S:16050 );
S:28838 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.media_cleanup_runs TO anon;
S:28839 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.media_cleanup_runs TO authenticated;
S:28840 GRANT ALL ON TABLE public.media_cleanup_runs TO service_role;
S:23947 CREATE POLICY media_cleanup_runs_admin_read ON public.media_cleanup_runs FOR SELECT TO authenticated USING (( SELECT public.has_permission('media.manage'::text) AS has_permission));
S:23941 ALTER TABLE public.media_cleanup_runs ENABLE ROW LEVEL SECURITY;
```

## public.media_files

```sql
S:16076 CREATE TABLE public.media_files (
S:16077     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16078     owner_id uuid DEFAULT auth.uid() NOT NULL,
S:16079     folder_id uuid,
S:16080     bucket text NOT NULL,
S:16081     path text NOT NULL,
S:16082     original_name text DEFAULT ''::text NOT NULL,
S:16083     mime text NOT NULL,
S:16084     size_bytes bigint NOT NULL,
S:16085     kind text NOT NULL,
S:16086     width integer,
S:16087     height integer,
S:16088     deleted_at timestamp with time zone,
S:16089     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16090     CONSTRAINT media_files_bucket_check CHECK ((bucket = ANY (ARRAY['media'::text, 'documents'::text]))),
S:16091     CONSTRAINT media_files_kind_check CHECK ((kind = ANY (ARRAY['image'::text, 'video'::text, 'pdf'::text, 'file'::text]))),
S:16092     CONSTRAINT media_files_size_bytes_check CHECK ((size_bytes > 0))
S:16093 );
S:28856 GRANT ALL ON TABLE public.media_files TO service_role;
S:28857 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_files TO authenticated;
S:23960 CREATE POLICY media_files_owner ON public.media_files TO authenticated USING ((owner_id = auth.uid())) WITH CHECK ((owner_id = auth.uid()));
S:23954 ALTER TABLE public.media_files ENABLE ROW LEVEL SECURITY;
```

## public.media_folders

```sql
S:16100 CREATE TABLE public.media_folders (
S:16101     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16102     owner_id uuid DEFAULT auth.uid() NOT NULL,
S:16103     parent_id uuid,
S:16104     name text NOT NULL,
S:16105     depth integer DEFAULT 1 NOT NULL,
S:16106     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16107     CONSTRAINT media_folders_depth_check CHECK (((depth >= 1) AND (depth <= 3))),
S:16108     CONSTRAINT media_folders_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))
S:16109 );
S:28864 GRANT ALL ON TABLE public.media_folders TO service_role;
S:28865 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.media_folders TO authenticated;
S:23973 CREATE POLICY media_folders_owner ON public.media_folders TO authenticated USING ((owner_id = auth.uid())) WITH CHECK ((owner_id = auth.uid()));
S:23967 ALTER TABLE public.media_folders ENABLE ROW LEVEL SECURITY;
```

## public.mega_menu_art

```sql
S:16116 CREATE TABLE public.mega_menu_art (
S:16117     category_id uuid NOT NULL,
S:16118     image_path text NOT NULL,
S:16119     mode text DEFAULT 'corner'::text NOT NULL,
S:16120     link_url text DEFAULT ''::text NOT NULL,
S:16121     is_active boolean DEFAULT true NOT NULL,
S:16122     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16123     CONSTRAINT mega_menu_art_image_path_check CHECK (((length(image_path) >= 3) AND (length(image_path) <= 300))),
S:16124     CONSTRAINT mega_menu_art_link_url_check CHECK ((length(link_url) <= 500)),
S:16125     CONSTRAINT mega_menu_art_mode_check CHECK ((mode = ANY (ARRAY['corner'::text, 'background'::text])))
S:16126 );
S:28872 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.mega_menu_art TO anon;
S:28873 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.mega_menu_art TO authenticated;
S:28874 GRANT ALL ON TABLE public.mega_menu_art TO service_role;
S:23986 CREATE POLICY mega_menu_art_read ON public.mega_menu_art FOR SELECT TO authenticated, anon USING ((is_active OR ( SELECT public.has_catalog('mega_menu'::text) AS has_catalog)));
S:23993 CREATE POLICY mega_menu_art_write ON public.mega_menu_art TO authenticated USING (( SELECT public.has_catalog('mega_menu'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('mega_menu'::text) AS has_catalog));
S:23980 ALTER TABLE public.mega_menu_art ENABLE ROW LEVEL SECURITY;
```

## public.message_deliveries

```sql
S:16133 CREATE TABLE public.message_deliveries (
S:16134     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16135     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16136     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16137     event_key text NOT NULL,
S:16138     audience text,
S:16139     channel text NOT NULL,
S:16140     user_id uuid,
S:16141     to_address text NOT NULL,
S:16142     status text DEFAULT 'queued'::text NOT NULL,
S:16143     provider_id text,
S:16144     wa_sender_id uuid,
S:16145     error text,
S:16146     segments integer,
S:16147     reference text,
S:16148     sent_at timestamp with time zone,
S:16149     delivered_at timestamp with time zone,
S:16150     read_at timestamp with time zone,
S:16151     CONSTRAINT message_deliveries_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'sms'::text, 'whatsapp'::text])))
S:16152 );
S:28881 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_deliveries TO anon;
S:28882 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_deliveries TO authenticated;
S:28883 GRANT ALL ON TABLE public.message_deliveries TO service_role;
S:24000 ALTER TABLE public.message_deliveries ENABLE ROW LEVEL SECURITY;
```

## public.message_routes

```sql
S:16159 CREATE TABLE public.message_routes (
S:16160     event_key text NOT NULL,
S:16161     audience text NOT NULL,
S:16162     enabled boolean DEFAULT true NOT NULL,
S:16163     email boolean DEFAULT false NOT NULL,
S:16164     sms boolean DEFAULT false NOT NULL,
S:16165     whatsapp boolean DEFAULT false NOT NULL,
S:16166     wa_sender_id uuid,
S:16167     staff_permission text,
S:16168     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16169     updated_by uuid,
S:16170     CONSTRAINT message_routes_audience_check CHECK ((audience = ANY (ARRAY['customer'::text, 'vendor'::text, 'staff'::text, 'admin'::text, 'account'::text]))),
S:16171     CONSTRAINT message_routes_event_key_check CHECK (((char_length(event_key) >= 1) AND (char_length(event_key) <= 80)))
S:16172 );
S:28890 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_routes TO anon;
S:28891 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_routes TO authenticated;
S:28892 GRANT ALL ON TABLE public.message_routes TO service_role;
S:24006 ALTER TABLE public.message_routes ENABLE ROW LEVEL SECURITY;
```

## public.message_texts

```sql
S:16179 CREATE TABLE public.message_texts (
S:16180     event_key text NOT NULL,
S:16181     channel text NOT NULL,
S:16182     body_ar text NOT NULL,
S:16183     body_en text NOT NULL,
S:16184     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16185     updated_by uuid,
S:16186     CONSTRAINT message_texts_body_ar_check CHECK (((char_length(body_ar) >= 1) AND (char_length(body_ar) <= 1600))),
S:16187     CONSTRAINT message_texts_body_en_check CHECK (((char_length(body_en) >= 1) AND (char_length(body_en) <= 1600))),
S:16188     CONSTRAINT message_texts_channel_check CHECK ((channel = ANY (ARRAY['sms'::text, 'whatsapp'::text]))),
S:16189     CONSTRAINT message_texts_event_key_check CHECK (((char_length(event_key) >= 1) AND (char_length(event_key) <= 80)))
S:16190 );
S:28899 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_texts TO anon;
S:28900 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.message_texts TO authenticated;
S:28901 GRANT ALL ON TABLE public.message_texts TO service_role;
S:24012 ALTER TABLE public.message_texts ENABLE ROW LEVEL SECURITY;
```

## public.notifications

```sql
S:16197 CREATE TABLE public.notifications (
S:16198     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16199     user_id uuid NOT NULL,
S:16200     type text NOT NULL,
S:16201     payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16202     read_at timestamp with time zone,
S:16203     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16204     emailed_at timestamp with time zone,
S:16205     email_status text
S:16206 );
S:28908 GRANT ALL ON TABLE public.notifications TO service_role;
S:28909 GRANT SELECT ON TABLE public.notifications TO authenticated;
S:28916 GRANT UPDATE(read_at) ON TABLE public.notifications TO authenticated;
S:24035 CREATE POLICY notifications_select_own ON public.notifications FOR SELECT TO authenticated USING ((user_id = auth.uid()));
S:24042 CREATE POLICY notifications_update_own ON public.notifications FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));
S:24029 ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
```

## public.order_documents

```sql
S:16213 CREATE TABLE public.order_documents (
S:16214     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16215     order_id uuid NOT NULL,
S:16216     vendor_id uuid,
S:16217     doc_type text NOT NULL,
S:16218     copies integer DEFAULT 1 NOT NULL,
S:16219     printed_by uuid,
S:16220     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16221     CONSTRAINT order_documents_copies_check CHECK (((copies >= 1) AND (copies <= 50))),
S:16222     CONSTRAINT order_documents_doc_type_check CHECK ((doc_type = ANY (ARRAY['invoice_admin'::text, 'label_carrier'::text, 'label_vendor'::text, 'invoice_vendor'::text, 'packing_slip'::text])))
S:16223 );
S:28923 GRANT ALL ON TABLE public.order_documents TO authenticated;
S:28924 GRANT ALL ON TABLE public.order_documents TO service_role;
S:23704 CREATE POLICY documents_select_reader ON public.order_documents FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id()) OR (EXISTS ( SELECT 1
S:23705    FROM public.orders o
S:23706   WHERE ((o.id = order_documents.order_id) AND (o.user_id = auth.uid()))))));
S:24049 ALTER TABLE public.order_documents ENABLE ROW LEVEL SECURITY;
```

## public.order_notes

```sql
S:16230 CREATE TABLE public.order_notes (
S:16231     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16232     order_id uuid NOT NULL,
S:16233     group_id uuid,
S:16234     author uuid,
S:16235     is_internal boolean DEFAULT false NOT NULL,
S:16236     body text NOT NULL,
S:16237     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16238     CONSTRAINT order_notes_body_check CHECK (((length(body) >= 1) AND (length(body) <= 2000)))
S:16239 );
S:28931 GRANT ALL ON TABLE public.order_notes TO authenticated;
S:28932 GRANT ALL ON TABLE public.order_notes TO service_role;
S:24018 CREATE POLICY notes_select_reader ON public.order_notes FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24019    FROM public.orders o
S:24020   WHERE ((o.id = order_notes.order_id) AND (o.user_id = auth.uid()) AND (NOT order_notes.is_internal)))) OR ((group_id IS NOT NULL) AND (NOT is_internal) AND (EXISTS ( SELECT 1
S:24021    FROM public.order_vendor_groups g
S:24022   WHERE ((g.id = order_notes.group_id) AND (g.vendor_id = public.own_vendor_id())))))));
S:24061 ALTER TABLE public.order_notes ENABLE ROW LEVEL SECURITY;
```

## public.order_sequences

```sql
S:16246 CREATE TABLE public.order_sequences (
S:16247     year smallint NOT NULL,
S:16248     last_seq integer DEFAULT 0 NOT NULL
S:16249 );
S:28939 GRANT ALL ON TABLE public.order_sequences TO service_role;
S:24073 CREATE POLICY order_sequences_admin ON public.order_sequences FOR SELECT TO authenticated USING (( SELECT public.has_permission('orders.view'::text) AS has_permission));
S:24067 ALTER TABLE public.order_sequences ENABLE ROW LEVEL SECURITY;
```

## public.order_status_history

```sql
S:16256 CREATE TABLE public.order_status_history (
S:16257     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16258     order_id uuid NOT NULL,
S:16259     group_id uuid,
S:16260     status text NOT NULL,
S:16261     note text DEFAULT ''::text NOT NULL,
S:16262     actor uuid,
S:16263     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16264 );
S:28946 GRANT ALL ON TABLE public.order_status_history TO authenticated;
S:28947 GRANT ALL ON TABLE public.order_status_history TO service_role;
S:23827 CREATE POLICY history_select_reader ON public.order_status_history FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:23828    FROM public.orders o
S:23829   WHERE ((o.id = order_status_history.order_id) AND (o.user_id = auth.uid())))) OR ((group_id IS NOT NULL) AND (EXISTS ( SELECT 1
S:23830    FROM public.order_vendor_groups g
S:23831   WHERE ((g.id = order_status_history.group_id) AND (g.vendor_id = public.own_vendor_id())))))));
S:24080 ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
```

## public.order_vendor_groups

```sql
S:16271 CREATE TABLE public.order_vendor_groups (
S:16272     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16273     order_id uuid NOT NULL,
S:16274     vendor_id uuid NOT NULL,
S:16275     status text DEFAULT 'pending'::text NOT NULL,
S:16276     shipping_mode text DEFAULT 'platform'::text NOT NULL,
S:16277     vendor_ship_status text DEFAULT 'not_required'::text NOT NULL,
S:16278     items_subtotal_piastres integer DEFAULT 0 NOT NULL,
S:16279     discount_piastres integer DEFAULT 0 NOT NULL,
S:16280     commission_piastres integer DEFAULT 0 NOT NULL,
S:16281     cancel_reason text,
S:16282     shipped_at timestamp with time zone,
S:16283     delivered_at timestamp with time zone,
S:16284     cancelled_at timestamp with time zone,
S:16285     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16286     CONSTRAINT order_vendor_groups_commission_piastres_check CHECK ((commission_piastres >= 0)),
S:16287     CONSTRAINT order_vendor_groups_discount_piastres_check CHECK ((discount_piastres >= 0)),
S:16288     CONSTRAINT order_vendor_groups_items_subtotal_piastres_check CHECK ((items_subtotal_piastres >= 0)),
S:16289     CONSTRAINT order_vendor_groups_shipping_mode_check CHECK ((shipping_mode = ANY (ARRAY['platform'::text, 'vendor'::text]))),
S:16290     CONSTRAINT order_vendor_groups_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'preparing'::text, 'on_hold'::text, 'handed_to_carrier'::text, 'out_for_delivery'::text, 'delivered'::text, 'cancelled'::text]))),
S:16291     CONSTRAINT order_vendor_groups_vendor_ship_status_check CHECK ((vendor_ship_status = ANY (ARRAY['not_required'::text, 'pending_admin'::text, 'approved'::text, 'rejected'::text])))
S:16292 );
S:28954 GRANT ALL ON TABLE public.order_vendor_groups TO authenticated;
S:28955 GRANT ALL ON TABLE public.order_vendor_groups TO service_role;
S:23818 CREATE POLICY groups_select_reader ON public.order_vendor_groups FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id()) OR (EXISTS ( SELECT 1
S:23819    FROM public.orders o
S:23820   WHERE ((o.id = order_vendor_groups.order_id) AND (o.user_id = auth.uid()))))));
S:24086 ALTER TABLE public.order_vendor_groups ENABLE ROW LEVEL SECURITY;
```

## public.packaging_balances

```sql
S:16299 CREATE TABLE public.packaging_balances (
S:16300     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16301     vendor_id uuid NOT NULL,
S:16302     order_id uuid NOT NULL,
S:16303     amount_piastres integer NOT NULL,
S:16304     original_piastres integer NOT NULL,
S:16305     status text DEFAULT 'open'::text NOT NULL,
S:16306     collected_at timestamp with time zone,
S:16307     collected_order_id uuid,
S:16308     collected_group_id uuid,
S:16309     wallet_tx_id uuid,
S:16310     note text,
S:16311     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16312     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16313     CONSTRAINT packaging_balances_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:16314     CONSTRAINT packaging_balances_original_piastres_check CHECK ((original_piastres >= 0)),
S:16315     CONSTRAINT packaging_balances_status_check CHECK ((status = ANY (ARRAY['open'::text, 'collected'::text, 'cancelled'::text, 'settled_by_return'::text])))
S:16316 );
S:28962 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_balances TO anon;
S:28963 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_balances TO authenticated;
S:28964 GRANT ALL ON TABLE public.packaging_balances TO service_role;
S:24111 CREATE POLICY packaging_balances_read ON public.packaging_balances FOR SELECT USING ((( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id())));
S:24105 ALTER TABLE public.packaging_balances ENABLE ROW LEVEL SECURITY;
```

## public.packaging_events

```sql
S:16323 CREATE TABLE public.packaging_events (
S:16324     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16325     order_id uuid NOT NULL,
S:16326     return_id uuid,
S:16327     event text NOT NULL,
S:16328     note text,
S:16329     meta jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16330     actor uuid,
S:16331     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16332 );
S:28971 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_events TO anon;
S:28972 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_events TO authenticated;
S:28973 GRANT ALL ON TABLE public.packaging_events TO service_role;
S:24124 CREATE POLICY packaging_events_read ON public.packaging_events FOR SELECT USING ((EXISTS ( SELECT 1
S:24125    FROM public.packaging_orders o
S:24126   WHERE ((o.id = packaging_events.order_id) AND (( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (o.vendor_id = public.own_vendor_id()))))));
S:24118 ALTER TABLE public.packaging_events ENABLE ROW LEVEL SECURITY;
```

## public.packaging_items

```sql
S:16339 CREATE TABLE public.packaging_items (
S:16340     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16341     sku text NOT NULL,
S:16342     category text DEFAULT 'other'::text NOT NULL,
S:16343     name_ar text NOT NULL,
S:16344     name_en text NOT NULL,
S:16345     description_ar text DEFAULT ''::text NOT NULL,
S:16346     description_en text DEFAULT ''::text NOT NULL,
S:16347     unit text DEFAULT 'piece'::text NOT NULL,
S:16348     roll_length_m integer,
S:16349     spec_ar text DEFAULT ''::text NOT NULL,
S:16350     spec_en text DEFAULT ''::text NOT NULL,
S:16351     price_piastres integer NOT NULL,
S:16352     meter_price_piastres integer,
S:16353     stock_base integer DEFAULT 0 NOT NULL,
S:16354     min_qty integer DEFAULT 1 NOT NULL,
S:16355     max_qty integer,
S:16356     image_path text,
S:16357     is_active boolean DEFAULT true NOT NULL,
S:16358     sort integer DEFAULT 0 NOT NULL,
S:16359     deleted_at timestamp with time zone,
S:16360     created_by uuid,
S:16361     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16362     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16363     CONSTRAINT packaging_items_category_check CHECK ((category = ANY (ARRAY['envelope'::text, 'bubble_wrap'::text, 'box'::text, 'tape'::text, 'other'::text]))),
S:16364     CONSTRAINT packaging_items_max_qty_check CHECK (((max_qty IS NULL) OR (max_qty >= 1))),
S:16365     CONSTRAINT packaging_items_meter_price_piastres_check CHECK (((meter_price_piastres IS NULL) OR (meter_price_piastres > 0))),
S:16366     CONSTRAINT packaging_items_min_qty_check CHECK ((min_qty >= 1)),
S:16367     CONSTRAINT packaging_items_name_ar_check CHECK (((length(TRIM(BOTH FROM name_ar)) >= 1) AND (length(TRIM(BOTH FROM name_ar)) <= 160))),
S:16368     CONSTRAINT packaging_items_name_en_check CHECK (((length(TRIM(BOTH FROM name_en)) >= 1) AND (length(TRIM(BOTH FROM name_en)) <= 160))),
S:16369     CONSTRAINT packaging_items_price_piastres_check CHECK ((price_piastres > 0)),
S:16370     CONSTRAINT packaging_items_roll_length_m_check CHECK (((roll_length_m IS NULL) OR (roll_length_m > 0))),
S:16371     CONSTRAINT packaging_items_stock_base_check CHECK ((stock_base >= 0)),
S:16372     CONSTRAINT packaging_items_unit_check CHECK ((unit = ANY (ARRAY['piece'::text, 'roll'::text]))),
S:16373     CONSTRAINT packaging_meter_needs_roll CHECK (((meter_price_piastres IS NULL) OR (unit = 'roll'::text))),
S:16374     CONSTRAINT packaging_roll_length CHECK (((unit <> 'roll'::text) OR (roll_length_m IS NOT NULL)))
S:16375 );
S:28980 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_items TO anon;
S:28981 GRANT SELECT,INSERT,REFERENCES,TRIGGER,MAINTAIN,UPDATE ON TABLE public.packaging_items TO authenticated;
S:28982 GRANT ALL ON TABLE public.packaging_items TO service_role;
S:24139 CREATE POLICY packaging_items_admin_insert ON public.packaging_items FOR INSERT WITH CHECK (( SELECT public.has_permission('packaging.manage'::text) AS has_permission));
S:24146 CREATE POLICY packaging_items_admin_update ON public.packaging_items FOR UPDATE USING (( SELECT public.has_permission('packaging.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('packaging.manage'::text) AS has_permission));
S:24153 CREATE POLICY packaging_items_read ON public.packaging_items FOR SELECT USING ((( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (is_active AND (deleted_at IS NULL) AND (public.own_vendor_id() IS NOT NULL))));
S:24133 ALTER TABLE public.packaging_items ENABLE ROW LEVEL SECURITY;
```

## public.packaging_order_items

```sql
S:16382 CREATE TABLE public.packaging_order_items (
S:16383     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16384     order_id uuid NOT NULL,
S:16385     item_id uuid NOT NULL,
S:16386     sku text NOT NULL,
S:16387     name_ar text NOT NULL,
S:16388     name_en text NOT NULL,
S:16389     unit text NOT NULL,
S:16390     qty integer NOT NULL,
S:16391     base_qty integer NOT NULL,
S:16392     unit_price_piastres integer NOT NULL,
S:16393     line_total_piastres integer NOT NULL,
S:16394     CONSTRAINT packaging_order_items_base_qty_check CHECK ((base_qty > 0)),
S:16395     CONSTRAINT packaging_order_items_line_total_piastres_check CHECK ((line_total_piastres > 0)),
S:16396     CONSTRAINT packaging_order_items_qty_check CHECK ((qty > 0)),
S:16397     CONSTRAINT packaging_order_items_unit_check CHECK ((unit = ANY (ARRAY['piece'::text, 'roll'::text, 'meter'::text]))),
S:16398     CONSTRAINT packaging_order_items_unit_price_piastres_check CHECK ((unit_price_piastres > 0))
S:16399 );
S:28989 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_order_items TO anon;
S:28990 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_order_items TO authenticated;
S:28991 GRANT ALL ON TABLE public.packaging_order_items TO service_role;
S:24166 CREATE POLICY packaging_order_items_read ON public.packaging_order_items FOR SELECT USING ((EXISTS ( SELECT 1
S:24167    FROM public.packaging_orders o
S:24168   WHERE ((o.id = packaging_order_items.order_id) AND (( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (o.vendor_id = public.own_vendor_id()))))));
S:24160 ALTER TABLE public.packaging_order_items ENABLE ROW LEVEL SECURITY;
```

## public.packaging_payments

```sql
S:16418 CREATE TABLE public.packaging_payments (
S:16419     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16420     order_id uuid NOT NULL,
S:16421     kind text NOT NULL,
S:16422     method text NOT NULL,
S:16423     provider text DEFAULT 'kashier'::text NOT NULL,
S:16424     provider_ref text NOT NULL,
S:16425     amount_piastres integer NOT NULL,
S:16426     status text NOT NULL,
S:16427     failure_reason text,
S:16428     raw_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16429     created_by uuid,
S:16430     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16431     mode text DEFAULT 'live'::text NOT NULL,
S:16432     CONSTRAINT packaging_payments_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:16433     CONSTRAINT packaging_payments_kind_check CHECK ((kind = ANY (ARRAY['full'::text, 'deposit'::text, 'balance'::text, 'cod'::text, 'refund'::text, 'overpayment'::text]))),
S:16434     CONSTRAINT packaging_payments_method_check CHECK ((method = ANY (ARRAY['card'::text, 'cod'::text, 'wallet'::text, 'manual'::text]))),
S:16435     CONSTRAINT packaging_payments_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text])))
S:16436 );
S:29007 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_payments TO anon;
S:29008 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_payments TO authenticated;
S:29009 GRANT ALL ON TABLE public.packaging_payments TO service_role;
S:24194 CREATE POLICY packaging_payments_read ON public.packaging_payments FOR SELECT USING ((EXISTS ( SELECT 1
S:24195    FROM public.packaging_orders o
S:24196   WHERE ((o.id = packaging_payments.order_id) AND (( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (o.vendor_id = public.own_vendor_id()))))));
S:24188 ALTER TABLE public.packaging_payments ENABLE ROW LEVEL SECURITY;
```

## public.packaging_return_items

```sql
S:16443 CREATE TABLE public.packaging_return_items (
S:16444     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16445     return_id uuid NOT NULL,
S:16446     order_item_id uuid NOT NULL,
S:16447     qty integer NOT NULL,
S:16448     CONSTRAINT packaging_return_items_qty_check CHECK ((qty > 0))
S:16449 );
S:29016 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_return_items TO anon;
S:29017 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_return_items TO authenticated;
S:29018 GRANT ALL ON TABLE public.packaging_return_items TO service_role;
S:24209 CREATE POLICY packaging_return_items_read ON public.packaging_return_items FOR SELECT USING ((EXISTS ( SELECT 1
S:24210    FROM public.packaging_returns r
S:24211   WHERE ((r.id = packaging_return_items.return_id) AND (( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (r.vendor_id = public.own_vendor_id()))))));
S:24203 ALTER TABLE public.packaging_return_items ENABLE ROW LEVEL SECURITY;
```

## public.packaging_returns

```sql
S:16468 CREATE TABLE public.packaging_returns (
S:16469     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16470     number text NOT NULL,
S:16471     order_id uuid NOT NULL,
S:16472     vendor_id uuid NOT NULL,
S:16473     source text DEFAULT 'vendor'::text NOT NULL,
S:16474     status text NOT NULL,
S:16475     reason text DEFAULT ''::text NOT NULL,
S:16476     admin_note text,
S:16477     refund_piastres integer DEFAULT 0 NOT NULL,
S:16478     refund_method text,
S:16479     refund_reference text,
S:16480     balance_offset_piastres integer DEFAULT 0 NOT NULL,
S:16481     restocked boolean DEFAULT false NOT NULL,
S:16482     created_by uuid,
S:16483     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16484     decided_at timestamp with time zone,
S:16485     received_at timestamp with time zone,
S:16486     refunded_at timestamp with time zone,
S:16487     CONSTRAINT packaging_returns_balance_offset_piastres_check CHECK ((balance_offset_piastres >= 0)),
S:16488     CONSTRAINT packaging_returns_refund_method_check CHECK (((refund_method IS NULL) OR (refund_method = ANY (ARRAY['wallet'::text, 'original'::text])))),
S:16489     CONSTRAINT packaging_returns_refund_piastres_check CHECK ((refund_piastres >= 0)),
S:16490     CONSTRAINT packaging_returns_source_check CHECK ((source = ANY (ARRAY['vendor'::text, 'admin'::text]))),
S:16491     CONSTRAINT packaging_returns_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'approved'::text, 'received'::text, 'refunded'::text, 'rejected'::text])))
S:16492 );
S:29034 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_returns TO anon;
S:29035 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.packaging_returns TO authenticated;
S:29036 GRANT ALL ON TABLE public.packaging_returns TO service_role;
S:24224 CREATE POLICY packaging_returns_read ON public.packaging_returns FOR SELECT USING ((( SELECT public.has_permission('packaging.view'::text) AS has_permission) OR (vendor_id = public.own_vendor_id())));
S:24218 ALTER TABLE public.packaging_returns ENABLE ROW LEVEL SECURITY;
```

## public.payments

```sql
S:16499 CREATE TABLE public.payments (
S:16500     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16501     order_id uuid NOT NULL,
S:16502     provider text DEFAULT 'kashier'::text NOT NULL,
S:16503     provider_ref text NOT NULL,
S:16504     amount_piastres integer NOT NULL,
S:16505     status text NOT NULL,
S:16506     raw_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16507     processed_at timestamp with time zone,
S:16508     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16509     mode text DEFAULT 'live'::text NOT NULL,
S:16510     CONSTRAINT payments_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:16511     CONSTRAINT payments_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'succeeded'::text, 'failed'::text])))
S:16512 );
S:29043 GRANT ALL ON TABLE public.payments TO authenticated;
S:29044 GRANT ALL ON TABLE public.payments TO service_role;
S:24244 CREATE POLICY payments_select_reader ON public.payments FOR SELECT TO authenticated USING ((( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24245    FROM public.orders o
S:24246   WHERE ((o.id = payments.order_id) AND (o.user_id = auth.uid()))))));
S:24238 ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
```

## public.penalty_rules

```sql
S:16519 CREATE TABLE public.penalty_rules (
S:16520     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16521     key text NOT NULL,
S:16522     name_ar text NOT NULL,
S:16523     name_en text NOT NULL,
S:16524     trigger_type text NOT NULL,
S:16525     threshold integer DEFAULT 1 NOT NULL,
S:16526     amount_piastres integer NOT NULL,
S:16527     is_active boolean DEFAULT true NOT NULL,
S:16528     deleted_at timestamp with time zone,
S:16529     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16530     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:16531     responsible_id uuid,
S:16532     CONSTRAINT penalty_rules_amount_piastres_check CHECK ((amount_piastres > 0)),
S:16533     CONSTRAINT penalty_rules_threshold_check CHECK ((threshold > 0)),
S:16534     CONSTRAINT penalty_rules_trigger_type_check CHECK ((trigger_type = ANY (ARRAY['returns_count'::text, 'defect_order'::text, 'low_rating'::text, 'packaging'::text, 'manual'::text])))
S:16535 );
S:29051 GRANT ALL ON TABLE public.penalty_rules TO authenticated;
S:29052 GRANT ALL ON TABLE public.penalty_rules TO service_role;
S:24266 CREATE POLICY penalty_rules_admin_all ON public.penalty_rules TO authenticated USING (( SELECT public.has_permission('penalties.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('penalties.manage'::text) AS has_permission));
S:24273 CREATE POLICY penalty_rules_read ON public.penalty_rules FOR SELECT TO authenticated USING ((is_active AND (deleted_at IS NULL)));
S:24260 ALTER TABLE public.penalty_rules ENABLE ROW LEVEL SECURITY;
```

## public.phone_codes

```sql
S:16542 CREATE TABLE public.phone_codes (
S:16543     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16544     phone text NOT NULL,
S:16545     purpose text NOT NULL,
S:16546     user_id uuid,
S:16547     code_hash text NOT NULL,
S:16548     attempts integer DEFAULT 0 NOT NULL,
S:16549     channel text,
S:16550     ip text,
S:16551     expires_at timestamp with time zone NOT NULL,
S:16552     consumed_at timestamp with time zone,
S:16553     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16554     CONSTRAINT phone_codes_phone_check CHECK ((phone ~ '^\+[1-9][0-9]{7,14}$'::text)),
S:16555     CONSTRAINT phone_codes_purpose_check CHECK ((purpose = ANY (ARRAY['verify'::text, 'checkout'::text, 'reset'::text])))
S:16556 );
S:29059 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.phone_codes TO anon;
S:29060 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.phone_codes TO authenticated;
S:29061 GRANT ALL ON TABLE public.phone_codes TO service_role;
S:24280 ALTER TABLE public.phone_codes ENABLE ROW LEVEL SECURITY;
```

## public.pickup_charges

```sql
S:16563 CREATE TABLE public.pickup_charges (
S:16564     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16565     vendor_id uuid NOT NULL,
S:16566     order_id uuid,
S:16567     group_id uuid,
S:16568     refund_request_id uuid,
S:16569     kind text NOT NULL,
S:16570     billing_mode text NOT NULL,
S:16571     units integer NOT NULL,
S:16572     rate_piastres integer NOT NULL,
S:16573     amount_piastres integer NOT NULL,
S:16574     wallet_tx_id uuid,
S:16575     created_by uuid,
S:16576     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16577     CONSTRAINT pickup_charges_amount_piastres_check CHECK ((amount_piastres >= 0)),
S:16578     CONSTRAINT pickup_charges_billing_mode_check CHECK ((billing_mode = ANY (ARRAY['per_shipment'::text, 'per_product'::text]))),
S:16579     CONSTRAINT pickup_charges_kind_check CHECK ((kind = ANY (ARRAY['outbound'::text, 'return'::text]))),
S:16580     CONSTRAINT pickup_charges_rate_piastres_check CHECK ((rate_piastres >= 0)),
S:16581     CONSTRAINT pickup_charges_units_check CHECK ((units >= 0))
S:16582 );
S:29068 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.pickup_charges TO anon;
S:29069 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.pickup_charges TO authenticated;
S:29070 GRANT ALL ON TABLE public.pickup_charges TO service_role;
S:24292 CREATE POLICY pickup_charges_read ON public.pickup_charges FOR SELECT USING (((vendor_id = public.own_vendor_id()) OR (( SELECT public.has_permission('withdrawals.view'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission))));
S:24286 ALTER TABLE public.pickup_charges ENABLE ROW LEVEL SECURITY;
```

## public.product_attribute_values

```sql
S:16589 CREATE TABLE public.product_attribute_values (
S:16590     product_id uuid NOT NULL,
S:16591     attribute_id uuid NOT NULL,
S:16592     option_id uuid,
S:16593     value_text text,
S:16594     value_number numeric,
S:16595     value_bool boolean,
S:16596     option_ids uuid[],
S:16597     value_text_en text,
S:16598     CONSTRAINT pav_option_required_for_choice CHECK (((option_id IS NOT NULL) OR ((value_text IS NOT NULL) OR (value_number IS NOT NULL) OR (value_bool IS NOT NULL))))
S:16599 );
S:29077 GRANT ALL ON TABLE public.product_attribute_values TO service_role;
S:29078 GRANT SELECT ON TABLE public.product_attribute_values TO anon;
S:29079 GRANT SELECT ON TABLE public.product_attribute_values TO authenticated;
S:24231 CREATE POLICY pav_read ON public.product_attribute_values FOR SELECT TO authenticated, anon USING ((public.product_is_public(product_id) OR public.product_owned_or_admin(product_id)));
S:24299 ALTER TABLE public.product_attribute_values ENABLE ROW LEVEL SECURITY;
```

## public.product_facets

```sql
S:16613 CREATE TABLE public.product_facets (
S:16614     product_id uuid NOT NULL,
S:16615     attribute_id uuid NOT NULL,
S:16616     option_id uuid NOT NULL
S:16617 );
S:29086 GRANT ALL ON TABLE public.product_facets TO service_role;
S:29087 GRANT SELECT ON TABLE public.product_facets TO anon;
S:29088 GRANT SELECT ON TABLE public.product_facets TO authenticated;
S:23784 CREATE POLICY facets_read ON public.product_facets FOR SELECT TO authenticated, anon USING ((public.product_is_public(product_id) OR public.product_owned_or_admin(product_id)));
S:24305 ALTER TABLE public.product_facets ENABLE ROW LEVEL SECURITY;
```

## public.product_tags

```sql
S:16624 CREATE TABLE public.product_tags (
S:16625     product_id uuid NOT NULL,
S:16626     tag_id uuid NOT NULL
S:16627 );
S:29095 GRANT ALL ON TABLE public.product_tags TO service_role;
S:29096 GRANT SELECT ON TABLE public.product_tags TO anon;
S:29097 GRANT SELECT ON TABLE public.product_tags TO authenticated;
S:24343 CREATE POLICY product_tags_read ON public.product_tags FOR SELECT TO authenticated, anon USING ((public.product_is_public(product_id) OR public.product_owned_or_admin(product_id)));
S:24337 ALTER TABLE public.product_tags ENABLE ROW LEVEL SECURITY;
```

## public.recently_viewed

```sql
S:16634 CREATE TABLE public.recently_viewed (
S:16635     user_id uuid NOT NULL,
S:16636     product_id uuid NOT NULL,
S:16637     viewed_at timestamp with time zone DEFAULT now() NOT NULL
S:16638 );
S:29104 GRANT ALL ON TABLE public.recently_viewed TO service_role;
S:29105 GRANT SELECT,DELETE ON TABLE public.recently_viewed TO authenticated;
S:24435 CREATE POLICY recent_delete_own ON public.recently_viewed FOR DELETE TO authenticated USING ((user_id = auth.uid()));
S:24442 CREATE POLICY recent_select_own ON public.recently_viewed FOR SELECT TO authenticated USING ((user_id = auth.uid()));
S:24449 ALTER TABLE public.recently_viewed ENABLE ROW LEVEL SECURITY;
```

## public.refund_events

```sql
S:16645 CREATE TABLE public.refund_events (
S:16646     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16647     refund_request_id uuid NOT NULL,
S:16648     event text NOT NULL,
S:16649     note text,
S:16650     meta jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16651     actor uuid,
S:16652     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16653 );
S:29112 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.refund_events TO anon;
S:29113 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.refund_events TO authenticated;
S:29114 GRANT ALL ON TABLE public.refund_events TO service_role;
S:24461 CREATE POLICY refund_events_read ON public.refund_events FOR SELECT USING ((( SELECT public.has_permission('refunds.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission) OR public.fn_refund_owned_by_me(refund_request_id) OR public.fn_refund_visible_to_vendor(refund_request_id)));
S:24455 ALTER TABLE public.refund_events ENABLE ROW LEVEL SECURITY;
```

## public.refund_replacements

```sql
S:16660 CREATE TABLE public.refund_replacements (
S:16661     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16662     refund_request_id uuid NOT NULL,
S:16663     variant_id uuid NOT NULL,
S:16664     product_id uuid NOT NULL,
S:16665     qty integer NOT NULL,
S:16666     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16667     CONSTRAINT refund_replacements_qty_check CHECK (((qty > 0) AND (qty <= 20)))
S:16668 );
S:29121 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.refund_replacements TO authenticated;
S:29122 GRANT ALL ON TABLE public.refund_replacements TO service_role;
S:24481 CREATE POLICY refund_replacements_read ON public.refund_replacements FOR SELECT TO authenticated USING ((( SELECT public.has_permission('refunds.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24482    FROM public.refund_requests r
S:24483   WHERE ((r.id = refund_replacements.refund_request_id) AND (r.user_id = auth.uid()))))));
S:24475 ALTER TABLE public.refund_replacements ENABLE ROW LEVEL SECURITY;
```

## public.refund_request_items

```sql
S:16675 CREATE TABLE public.refund_request_items (
S:16676     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16677     refund_request_id uuid NOT NULL,
S:16678     order_item_id uuid NOT NULL,
S:16679     qty integer NOT NULL,
S:16680     reason text NOT NULL,
S:16681     decision text,
S:16682     fault text,
S:16683     refund_amount_piastres integer,
S:16684     restock boolean DEFAULT true NOT NULL,
S:16685     decided_by uuid,
S:16686     decided_at timestamp with time zone,
S:16687     vendor_id uuid,
S:16688     group_id uuid,
S:16689     vendor_debit_piastres integer DEFAULT 0 NOT NULL,
S:16690     commission_share_piastres integer DEFAULT 0 NOT NULL,
S:16691     restocked_qty integer DEFAULT 0 NOT NULL,
S:16692     CONSTRAINT refund_request_items_decision_check CHECK ((decision = ANY (ARRAY['approve'::text, 'partial'::text, 'reject'::text]))),
S:16693     CONSTRAINT refund_request_items_fault_check CHECK ((fault = ANY (ARRAY['vendor'::text, 'shipping'::text, 'customer'::text, 'defect'::text]))),
S:16694     CONSTRAINT refund_request_items_qty_check CHECK ((qty > 0)),
S:16695     CONSTRAINT refund_request_items_reason_check CHECK ((reason = ANY (ARRAY['defect'::text, 'wrong_item'::text, 'damaged'::text, 'not_received'::text, 'change_of_mind'::text]))),
S:16696     CONSTRAINT refund_request_items_refund_amount_piastres_check CHECK (((refund_amount_piastres IS NULL) OR (refund_amount_piastres >= 0)))
S:16697 );
S:29129 GRANT ALL ON TABLE public.refund_request_items TO authenticated;
S:29130 GRANT ALL ON TABLE public.refund_request_items TO service_role;
S:24468 CREATE POLICY refund_items_select_reader ON public.refund_request_items FOR SELECT TO authenticated USING ((( SELECT public.has_permission('refunds.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission) OR public.fn_refund_owned_by_me(refund_request_id) OR public.fn_refund_item_mine(order_item_id)));
S:24490 ALTER TABLE public.refund_request_items ENABLE ROW LEVEL SECURITY;
```

## public.refund_requests

```sql
S:16704 CREATE TABLE public.refund_requests (
S:16705     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16706     order_id uuid NOT NULL,
S:16707     user_id uuid NOT NULL,
S:16708     kind text NOT NULL,
S:16709     description text DEFAULT ''::text NOT NULL,
S:16710     evidence jsonb DEFAULT '[]'::jsonb NOT NULL,
S:16711     status text DEFAULT 'pending_admin'::text NOT NULL,
S:16712     decision_note text,
S:16713     decided_at timestamp with time zone,
S:16714     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16715     executed_at timestamp with time zone,
S:16716     executed_by uuid,
S:16717     execution_note text,
S:16718     source text DEFAULT 'customer'::text NOT NULL,
S:16719     created_by uuid,
S:16720     logistics_status text DEFAULT 'awaiting_return'::text NOT NULL,
S:16721     received_at timestamp with time zone,
S:16722     items_refund_piastres integer DEFAULT 0 NOT NULL,
S:16723     shipping_refund_piastres integer DEFAULT 0 NOT NULL,
S:16724     deduction_piastres integer DEFAULT 0 NOT NULL,
S:16725     refund_total_piastres integer DEFAULT 0 NOT NULL,
S:16726     refund_method text,
S:16727     refund_reference text,
S:16728     settled_at timestamp with time zone,
S:16729     resolution text DEFAULT 'refund'::text NOT NULL,
S:16730     exchange_order_id uuid,
S:16731     credit_destination text,
S:16732     exchange_applied_piastres integer DEFAULT 0 NOT NULL,
S:16733     exchange_wallet_piastres integer DEFAULT 0 NOT NULL,
S:16734     exchange_hold_piastres integer DEFAULT 0 NOT NULL,
S:16735     CONSTRAINT refund_requests_credit_destination_check CHECK (((credit_destination IS NULL) OR (credit_destination = ANY (ARRAY['wallet'::text, 'original'::text])))),
S:16736     CONSTRAINT refund_requests_description_check CHECK ((length(description) <= 2000)),
S:16737     CONSTRAINT refund_requests_exchange_hold_check CHECK ((exchange_hold_piastres >= 0)),
S:16738     CONSTRAINT refund_requests_exchange_money_check CHECK (((exchange_applied_piastres >= 0) AND (exchange_wallet_piastres >= 0))),
S:16739     CONSTRAINT refund_requests_kind_check CHECK ((kind = ANY (ARRAY['return'::text, 'warranty'::text]))),
S:16740     CONSTRAINT refund_requests_logistics_check CHECK ((logistics_status = ANY (ARRAY['awaiting_return'::text, 'received'::text, 'not_required'::text]))),
S:16741     CONSTRAINT refund_requests_method_check CHECK (((refund_method IS NULL) OR (refund_method = ANY (ARRAY['original'::text, 'bank_transfer'::text, 'wallet'::text, 'cash'::text, 'other'::text, 'store_wallet'::text, 'exchange'::text])))),
S:16742     CONSTRAINT refund_requests_money_check CHECK (((items_refund_piastres >= 0) AND (shipping_refund_piastres >= 0) AND (deduction_piastres >= 0) AND (refund_total_piastres >= 0))),
S:16743     CONSTRAINT refund_requests_resolution_check CHECK ((resolution = ANY (ARRAY['refund'::text, 'same_product'::text, 'other_products'::text]))),
S:16744     CONSTRAINT refund_requests_source_check CHECK ((source = ANY (ARRAY['customer'::text, 'admin'::text, 'cancel'::text]))),
S:16745     CONSTRAINT refund_requests_status_check CHECK ((status = ANY (ARRAY['pending_admin'::text, 'approved'::text, 'rejected'::text, 'refunded'::text, 'closed'::text])))
S:16746 );
S:29137 GRANT ALL ON TABLE public.refund_requests TO authenticated;
S:29138 GRANT ALL ON TABLE public.refund_requests TO service_role;
S:24502 CREATE POLICY refund_requests_select_reader ON public.refund_requests FOR SELECT TO authenticated USING ((( SELECT public.has_permission('refunds.view'::text) AS has_permission) OR ( SELECT public.has_permission('orders.view'::text) AS has_permission) OR (user_id = auth.uid()) OR public.fn_refund_visible_to_vendor(id)));
S:24496 ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;
```

## public.roles

```sql
S:16753 CREATE TABLE public.roles (
S:16754     slug text NOT NULL,
S:16755     name_ar text NOT NULL,
S:16756     name_en text NOT NULL,
S:16757     permissions jsonb DEFAULT '[]'::jsonb NOT NULL,
S:16758     is_system boolean DEFAULT false NOT NULL,
S:16759     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16760 );
S:29145 GRANT ALL ON TABLE public.roles TO service_role;
S:29146 GRANT SELECT ON TABLE public.roles TO authenticated;
S:24556 CREATE POLICY roles_admin_write ON public.roles TO authenticated USING ((( SELECT public.is_admin() AS is_admin) OR (( SELECT public.has_permission('staff.manage'::text) AS has_permission) AND (NOT is_system)))) WITH CHECK ((( SELECT public.is_admin() AS is_admin) OR (( SELECT public.has_permission('staff.manage'::text) AS has_permission) AND (NOT is_system) AND (slug <> ALL (ARRAY['admin'::text, 'staff'::text, 'vendor'::text, 'customer'::text])))));
S:24563 CREATE POLICY roles_read ON public.roles FOR SELECT TO authenticated USING (true);
S:24550 ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
```

## public.service_groups

```sql
S:16774 CREATE TABLE public.service_groups (
S:16775     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16776     code text,
S:16777     name_ar text NOT NULL,
S:16778     name_en text NOT NULL,
S:16779     desc_ar text DEFAULT ''::text NOT NULL,
S:16780     desc_en text DEFAULT ''::text NOT NULL,
S:16781     icon text DEFAULT 'sparkles'::text NOT NULL,
S:16782     sort integer DEFAULT 0 NOT NULL,
S:16783     is_active boolean DEFAULT true NOT NULL,
S:16784     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16785 );
S:29153 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_groups TO anon;
S:29154 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.service_groups TO authenticated;
S:29155 GRANT ALL ON TABLE public.service_groups TO service_role;
S:24576 CREATE POLICY service_groups_admin ON public.service_groups TO authenticated USING (( SELECT public.has_permission('services.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('services.manage'::text) AS has_permission));
S:24583 CREATE POLICY service_groups_read ON public.service_groups FOR SELECT TO authenticated USING ((is_active OR ( SELECT public.has_permission('services.manage'::text) AS has_permission)));
S:24570 ALTER TABLE public.service_groups ENABLE ROW LEVEL SECURITY;
```

## public.service_order_events

```sql
S:16792 CREATE TABLE public.service_order_events (
S:16793     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16794     order_id uuid NOT NULL,
S:16795     kind text NOT NULL,
S:16796     note text,
S:16797     data jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16798     actor uuid,
S:16799     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16800 );
S:29162 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_order_events TO anon;
S:29163 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_order_events TO authenticated;
S:29164 GRANT ALL ON TABLE public.service_order_events TO service_role;
S:24596 CREATE POLICY service_order_events_read ON public.service_order_events FOR SELECT TO authenticated USING ((( SELECT public.has_permission('services.manage'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24597    FROM public.service_orders o
S:24598   WHERE ((o.id = service_order_events.order_id) AND (o.vendor_id = public.own_vendor_id()))))));
S:24590 ALTER TABLE public.service_order_events ENABLE ROW LEVEL SECURITY;
```

## public.service_order_payments

```sql
S:16807 CREATE TABLE public.service_order_payments (
S:16808     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16809     order_id uuid NOT NULL,
S:16810     provider text NOT NULL,
S:16811     provider_ref text NOT NULL,
S:16812     amount_piastres integer NOT NULL,
S:16813     status text NOT NULL,
S:16814     failure_reason text,
S:16815     raw_payload jsonb DEFAULT '{}'::jsonb NOT NULL,
S:16816     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16817     CONSTRAINT service_order_payments_status_check CHECK ((status = ANY (ARRAY['succeeded'::text, 'failed'::text])))
S:16818 );
S:29171 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_order_payments TO anon;
S:29172 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.service_order_payments TO authenticated;
S:29173 GRANT ALL ON TABLE public.service_order_payments TO service_role;
S:24611 CREATE POLICY service_order_payments_read ON public.service_order_payments FOR SELECT TO authenticated USING ((( SELECT public.has_permission('services.manage'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24612    FROM public.service_orders o
S:24613   WHERE ((o.id = service_order_payments.order_id) AND (o.vendor_id = public.own_vendor_id()))))));
S:24605 ALTER TABLE public.service_order_payments ENABLE ROW LEVEL SECURITY;
```

## public.settings

```sql
S:16837 CREATE TABLE public.settings (
S:16838     key text NOT NULL,
S:16839     value jsonb NOT NULL,
S:16840     updated_by uuid,
S:16841     updated_at timestamp with time zone DEFAULT now() NOT NULL
S:16842 );
S:29189 GRANT ALL ON TABLE public.settings TO service_role;
S:29190 GRANT SELECT ON TABLE public.settings TO anon;
S:29191 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.settings TO authenticated;
S:24659 CREATE POLICY settings_delete_permissioned ON public.settings FOR DELETE TO authenticated USING (public.has_any_settings());
S:24666 CREATE POLICY settings_read_permissioned ON public.settings FOR SELECT TO authenticated USING (public.has_any_settings());
S:24673 CREATE POLICY settings_read_public ON public.settings FOR SELECT TO authenticated, anon USING (public.is_public_setting(key));
S:24680 CREATE POLICY settings_update_permissioned ON public.settings FOR UPDATE TO authenticated USING (public.has_any_settings()) WITH CHECK (public.has_any_settings());
S:24687 CREATE POLICY settings_write_permissioned ON public.settings FOR INSERT TO authenticated WITH CHECK (public.has_any_settings());
S:24653 ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
```

## public.size_type_categories

```sql
S:16849 CREATE TABLE public.size_type_categories (
S:16850     size_type_id uuid NOT NULL,
S:16851     category_id uuid NOT NULL
S:16852 );
S:29198 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.size_type_categories TO anon;
S:29199 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.size_type_categories TO authenticated;
S:29200 GRANT ALL ON TABLE public.size_type_categories TO service_role;
S:24700 CREATE POLICY size_type_categories_admin ON public.size_type_categories TO authenticated USING (( SELECT public.has_catalog('size_types'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('size_types'::text) AS has_catalog));
S:24707 CREATE POLICY size_type_categories_read ON public.size_type_categories FOR SELECT TO authenticated, anon USING (true);
S:24694 ALTER TABLE public.size_type_categories ENABLE ROW LEVEL SECURITY;
```

## public.size_types

```sql
S:16859 CREATE TABLE public.size_types (
S:16860     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16861     code text NOT NULL,
S:16862     name_ar text NOT NULL,
S:16863     name_en text NOT NULL,
S:16864     sort integer DEFAULT 0 NOT NULL,
S:16865     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16866 );
S:29207 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.size_types TO anon;
S:29208 GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,MAINTAIN,UPDATE ON TABLE public.size_types TO authenticated;
S:29209 GRANT ALL ON TABLE public.size_types TO service_role;
S:24720 CREATE POLICY size_types_admin ON public.size_types TO authenticated USING (( SELECT public.has_catalog('size_types'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('size_types'::text) AS has_catalog));
S:24727 CREATE POLICY size_types_read ON public.size_types FOR SELECT TO authenticated, anon USING (true);
S:24714 ALTER TABLE public.size_types ENABLE ROW LEVEL SECURITY;
```

## public.slug_redirects

```sql
S:16873 CREATE TABLE public.slug_redirects (
S:16874     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16875     kind text NOT NULL,
S:16876     old_slug_ar text NOT NULL,
S:16877     old_slug_en text NOT NULL,
S:16878     new_slug_ar text NOT NULL,
S:16879     new_slug_en text NOT NULL,
S:16880     is_active boolean DEFAULT true NOT NULL,
S:16881     created_by uuid,
S:16882     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16883     CONSTRAINT slug_redirects_kind_check CHECK ((kind = ANY (ARRAY['page'::text, 'post'::text])))
S:16884 );
S:29216 GRANT ALL ON TABLE public.slug_redirects TO service_role;
S:29217 GRANT SELECT ON TABLE public.slug_redirects TO anon;
S:29218 GRANT SELECT ON TABLE public.slug_redirects TO authenticated;
S:24740 CREATE POLICY slug_redirects_admin ON public.slug_redirects TO authenticated USING (( SELECT public.is_admin() AS is_admin)) WITH CHECK (( SELECT public.is_admin() AS is_admin));
S:24747 CREATE POLICY slug_redirects_read ON public.slug_redirects FOR SELECT USING (is_active);
S:24734 ALTER TABLE public.slug_redirects ENABLE ROW LEVEL SECURITY;
```

## public.staging_areas

```sql
S:16891 CREATE TABLE public.staging_areas (
S:16892     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16893     batch_id uuid NOT NULL,
S:16894     src_row integer NOT NULL,
S:16895     gov_name_ar text NOT NULL,
S:16896     gov_name_en text NOT NULL,
S:16897     gov_key text NOT NULL,
S:16898     name_ar text NOT NULL,
S:16899     name_en text DEFAULT ''::text NOT NULL,
S:16900     source_key text NOT NULL,
S:16901     shipping_fee_piastres integer DEFAULT 10000 NOT NULL,
S:16902     pickup_fee_piastres integer DEFAULT 2000 NOT NULL,
S:16903     sort integer DEFAULT 0 NOT NULL,
S:16904     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16905     CONSTRAINT staging_areas_pickup_fee_piastres_check CHECK (((pickup_fee_piastres >= 0) AND (pickup_fee_piastres <= 1000000))),
S:16906     CONSTRAINT staging_areas_shipping_fee_piastres_check CHECK (((shipping_fee_piastres >= 0) AND (shipping_fee_piastres <= 1000000)))
S:16907 );
S:29225 GRANT ALL ON TABLE public.staging_areas TO authenticated;
S:29226 GRANT ALL ON TABLE public.staging_areas TO service_role;
S:24760 CREATE POLICY staging_areas_admin_read ON public.staging_areas FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24754 ALTER TABLE public.staging_areas ENABLE ROW LEVEL SECURITY;
```

## public.staging_categories

```sql
S:16914 CREATE TABLE public.staging_categories (
S:16915     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16916     batch_id uuid NOT NULL,
S:16917     src_row integer NOT NULL,
S:16918     level smallint NOT NULL,
S:16919     source_key text NOT NULL,
S:16920     parent_key text,
S:16921     name_ar text DEFAULT ''::text NOT NULL,
S:16922     name_en text DEFAULT ''::text NOT NULL,
S:16923     slug_ar text NOT NULL,
S:16924     slug_en text NOT NULL,
S:16925     sort integer DEFAULT 0 NOT NULL,
S:16926     ar_missing boolean DEFAULT false NOT NULL,
S:16927     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16928     CONSTRAINT staging_categories_level_check CHECK (((level >= 1) AND (level <= 3)))
S:16929 );
S:29233 GRANT ALL ON TABLE public.staging_categories TO authenticated;
S:29234 GRANT ALL ON TABLE public.staging_categories TO service_role;
S:24773 CREATE POLICY staging_categories_admin_read ON public.staging_categories FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24767 ALTER TABLE public.staging_categories ENABLE ROW LEVEL SECURITY;
```

## public.staging_group_links

```sql
S:16936 CREATE TABLE public.staging_group_links (
S:16937     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16938     batch_id uuid NOT NULL,
S:16939     group_key text NOT NULL,
S:16940     spec_key text NOT NULL,
S:16941     sort integer DEFAULT 0 NOT NULL
S:16942 );
S:29241 GRANT ALL ON TABLE public.staging_group_links TO authenticated;
S:29242 GRANT ALL ON TABLE public.staging_group_links TO service_role;
S:24786 CREATE POLICY staging_group_links_admin_read ON public.staging_group_links FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24780 ALTER TABLE public.staging_group_links ENABLE ROW LEVEL SECURITY;
```

## public.staging_groups

```sql
S:16949 CREATE TABLE public.staging_groups (
S:16950     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16951     batch_id uuid NOT NULL,
S:16952     src_row integer NOT NULL,
S:16953     name_en text NOT NULL,
S:16954     name_ar text DEFAULT ''::text NOT NULL,
S:16955     source_key text NOT NULL,
S:16956     spec_keys text[] DEFAULT '{}'::text[] NOT NULL,
S:16957     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16958 );
S:29249 GRANT ALL ON TABLE public.staging_groups TO authenticated;
S:29250 GRANT ALL ON TABLE public.staging_groups TO service_role;
S:24799 CREATE POLICY staging_groups_admin_read ON public.staging_groups FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24793 ALTER TABLE public.staging_groups ENABLE ROW LEVEL SECURITY;
```

## public.staging_shared_products

```sql
S:16965 CREATE TABLE public.staging_shared_products (
S:16966     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16967     batch_id uuid NOT NULL,
S:16968     src_row integer NOT NULL,
S:16969     type_en text NOT NULL,
S:16970     type_ar text DEFAULT ''::text NOT NULL,
S:16971     type_key text NOT NULL,
S:16972     cat_keys text[] DEFAULT '{}'::text[] NOT NULL,
S:16973     created_at timestamp with time zone DEFAULT now() NOT NULL
S:16974 );
S:29257 GRANT ALL ON TABLE public.staging_shared_products TO authenticated;
S:29258 GRANT ALL ON TABLE public.staging_shared_products TO service_role;
S:24812 CREATE POLICY staging_shared_products_admin_read ON public.staging_shared_products FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24806 ALTER TABLE public.staging_shared_products ENABLE ROW LEVEL SECURITY;
```

## public.staging_specs

```sql
S:16981 CREATE TABLE public.staging_specs (
S:16982     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:16983     batch_id uuid NOT NULL,
S:16984     src_row integer NOT NULL,
S:16985     src_id integer,
S:16986     name_en text NOT NULL,
S:16987     name_ar text DEFAULT ''::text NOT NULL,
S:16988     source_key text NOT NULL,
S:16989     spec_type text NOT NULL,
S:16990     unit_en text DEFAULT ''::text NOT NULL,
S:16991     unit_ar text DEFAULT ''::text NOT NULL,
S:16992     ar_missing boolean DEFAULT false NOT NULL,
S:16993     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:16994     CONSTRAINT staging_specs_spec_type_check CHECK ((spec_type = ANY (ARRAY['text'::text, 'number'::text])))
S:16995 );
S:29265 GRANT ALL ON TABLE public.staging_specs TO authenticated;
S:29266 GRANT ALL ON TABLE public.staging_specs TO service_role;
S:24825 CREATE POLICY staging_specs_admin_read ON public.staging_specs FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24819 ALTER TABLE public.staging_specs ENABLE ROW LEVEL SECURITY;
```

## public.staging_templates

```sql
S:17002 CREATE TABLE public.staging_templates (
S:17003     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17004     batch_id uuid NOT NULL,
S:17005     src_row integer NOT NULL,
S:17006     version integer DEFAULT 1 NOT NULL,
S:17007     type_key text NOT NULL,
S:17008     group_key text,
S:17009     family text DEFAULT ''::text NOT NULL,
S:17010     fields text[] DEFAULT '{}'::text[] NOT NULL,
S:17011     variant_axes text[] DEFAULT '{}'::text[] NOT NULL,
S:17012     source text NOT NULL,
S:17013     confidence text DEFAULT 'review'::text NOT NULL,
S:17014     review_status text DEFAULT 'pending'::text NOT NULL,
S:17015     review_note text DEFAULT ''::text NOT NULL,
S:17016     reviewed_by uuid,
S:17017     reviewed_at timestamp with time zone,
S:17018     is_latest boolean DEFAULT true NOT NULL,
S:17019     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17020     CONSTRAINT staging_templates_confidence_check CHECK ((confidence = ANY (ARRAY['exact'::text, 'review'::text, 'none'::text]))),
S:17021     CONSTRAINT staging_templates_review_status_check CHECK ((review_status = ANY (ARRAY['pending'::text, 'approved'::text, 'adjusted'::text, 'rejected'::text]))),
S:17022     CONSTRAINT staging_templates_source_check CHECK ((source = ANY (ARRAY['exact'::text, 'new_family'::text])))
S:17023 );
S:29273 GRANT ALL ON TABLE public.staging_templates TO authenticated;
S:29274 GRANT ALL ON TABLE public.staging_templates TO service_role;
S:24838 CREATE POLICY staging_templates_admin_read ON public.staging_templates FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24832 ALTER TABLE public.staging_templates ENABLE ROW LEVEL SECURITY;
```

## public.staging_types

```sql
S:17030 CREATE TABLE public.staging_types (
S:17031     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17032     batch_id uuid NOT NULL,
S:17033     src_row integer NOT NULL,
S:17034     name_en text NOT NULL,
S:17035     name_ar text DEFAULT ''::text NOT NULL,
S:17036     source_key text NOT NULL,
S:17037     leaf_keys text[] DEFAULT '{}'::text[] NOT NULL,
S:17038     template_kind text NOT NULL,
S:17039     group_key text,
S:17040     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17041     CONSTRAINT staging_types_template_kind_check CHECK ((template_kind = ANY (ARRAY['exact'::text, 'new_family'::text, 'none'::text])))
S:17042 );
S:29281 GRANT ALL ON TABLE public.staging_types TO authenticated;
S:29282 GRANT ALL ON TABLE public.staging_types TO service_role;
S:24851 CREATE POLICY staging_types_admin_read ON public.staging_types FOR SELECT TO authenticated USING (( SELECT public.is_admin() AS is_admin));
S:24845 ALTER TABLE public.staging_types ENABLE ROW LEVEL SECURITY;
```

## public.static_pages

```sql
S:17049 CREATE TABLE public.static_pages (
S:17050     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17051     slug_ar text NOT NULL,
S:17052     slug_en text NOT NULL,
S:17053     title_ar text NOT NULL,
S:17054     title_en text NOT NULL,
S:17055     content_ar text DEFAULT ''::text NOT NULL,
S:17056     content_en text DEFAULT ''::text NOT NULL,
S:17057     show_in_header boolean DEFAULT false NOT NULL,
S:17058     is_active boolean DEFAULT true NOT NULL,
S:17059     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17060     created_at timestamp with time zone DEFAULT now() NOT NULL
S:17061 );
S:29289 GRANT ALL ON TABLE public.static_pages TO service_role;
S:29290 GRANT SELECT ON TABLE public.static_pages TO anon;
S:29291 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.static_pages TO authenticated;
S:24864 CREATE POLICY static_pages_admin_write ON public.static_pages TO authenticated USING (( SELECT public.has_permission('pages.manage'::text) AS has_permission)) WITH CHECK (( SELECT public.has_permission('pages.manage'::text) AS has_permission));
S:24871 CREATE POLICY static_pages_read ON public.static_pages FOR SELECT TO authenticated, anon USING (is_active);
S:24858 ALTER TABLE public.static_pages ENABLE ROW LEVEL SECURITY;
```

## public.store_members

```sql
S:17068 CREATE TABLE public.store_members (
S:17069     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17070     vendor_id uuid NOT NULL,
S:17071     user_id uuid NOT NULL,
S:17072     role text DEFAULT 'staff'::text NOT NULL,
S:17073     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17074     CONSTRAINT store_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'staff'::text])))
S:17075 );
S:29298 GRANT ALL ON TABLE public.store_members TO service_role;
S:29299 GRANT SELECT ON TABLE public.store_members TO authenticated;
S:24884 CREATE POLICY store_members_select_own ON public.store_members FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission)));
S:24878 ALTER TABLE public.store_members ENABLE ROW LEVEL SECURITY;
```

## public.tags

```sql
S:17082 CREATE TABLE public.tags (
S:17083     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17084     name_ar text NOT NULL,
S:17085     name_en text NOT NULL,
S:17086     slug text NOT NULL,
S:17087     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17088     deleted_at timestamp with time zone
S:17089 );
S:29306 GRANT ALL ON TABLE public.tags TO service_role;
S:29307 GRANT SELECT ON TABLE public.tags TO anon;
S:29308 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tags TO authenticated;
S:24897 CREATE POLICY tags_read_admin ON public.tags FOR SELECT TO authenticated USING (( SELECT public.has_catalog('tags'::text) AS has_catalog));
S:24904 CREATE POLICY tags_read_public ON public.tags FOR SELECT TO authenticated, anon USING ((deleted_at IS NULL));
S:24911 CREATE POLICY tags_write_admin ON public.tags TO authenticated USING (( SELECT public.has_catalog('tags'::text) AS has_catalog)) WITH CHECK (( SELECT public.has_catalog('tags'::text) AS has_catalog));
S:24891 ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
```

## public.user_addresses

```sql
S:17096 CREATE TABLE public.user_addresses (
S:17097     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17098     user_id uuid NOT NULL,
S:17099     label text,
S:17100     full_name text NOT NULL,
S:17101     phone text NOT NULL,
S:17102     governorate_id smallint NOT NULL,
S:17103     area_id bigint NOT NULL,
S:17104     address1 text NOT NULL,
S:17105     address2 text,
S:17106     postal_code text,
S:17107     is_default boolean DEFAULT false NOT NULL,
S:17108     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17109     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17110     phone_alternate text,
S:17111     lat numeric(9,6),
S:17112     lng numeric(9,6),
S:17113     geo_accuracy integer,
S:17114     CONSTRAINT user_addresses_geo_accuracy_check CHECK (((geo_accuracy IS NULL) OR ((geo_accuracy >= 1) AND (geo_accuracy <= 5000)))),
S:17115     CONSTRAINT user_addresses_pin_bounds CHECK (((lat IS NULL) OR (((lat >= (22)::numeric) AND (lat <= 32.5)) AND ((lng >= (24)::numeric) AND (lng <= 37.5))))),
S:17116     CONSTRAINT user_addresses_pin_complete CHECK ((((lat IS NULL) AND (lng IS NULL)) OR ((lat IS NOT NULL) AND (lng IS NOT NULL))))
S:17117 );
S:29315 GRANT ALL ON TABLE public.user_addresses TO service_role;
S:29316 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.user_addresses TO authenticated;
S:23238 CREATE POLICY addresses_own_all ON public.user_addresses TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));
S:24918 ALTER TABLE public.user_addresses ENABLE ROW LEVEL SECURITY;
```

## public.user_permissions

```sql
S:17124 CREATE TABLE public.user_permissions (
S:17125     user_id uuid NOT NULL,
S:17126     permission text NOT NULL,
S:17127     granted boolean NOT NULL,
S:17128     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17129     CONSTRAINT user_permissions_permission_check CHECK ((permission ~ '^[a-z_]+\.[a-z_]+$'::text))
S:17130 );
S:29323 GRANT ALL ON TABLE public.user_permissions TO service_role;
S:29324 GRANT SELECT ON TABLE public.user_permissions TO authenticated;
S:24930 CREATE POLICY user_permissions_read ON public.user_permissions FOR SELECT TO authenticated USING (((user_id = auth.uid()) OR ( SELECT public.has_permission('staff.manage'::text) AS has_permission)));
S:24924 ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;
```

## public.user_verified_phones

```sql
S:17137 CREATE TABLE public.user_verified_phones (
S:17138     user_id uuid NOT NULL,
S:17139     phone text NOT NULL,
S:17140     verified_at timestamp with time zone DEFAULT now() NOT NULL,
S:17141     CONSTRAINT user_verified_phones_phone_check CHECK ((phone ~ '^\+[1-9][0-9]{7,14}$'::text))
S:17142 );
S:29331 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.user_verified_phones TO anon;
S:29332 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.user_verified_phones TO authenticated;
S:29333 GRANT ALL ON TABLE public.user_verified_phones TO service_role;
S:24943 CREATE POLICY user_verified_phones_own ON public.user_verified_phones FOR SELECT TO authenticated USING ((user_id = auth.uid()));
S:24937 ALTER TABLE public.user_verified_phones ENABLE ROW LEVEL SECURITY;
```

## public.withdrawal_requests

```sql
S:17197 CREATE TABLE public.withdrawal_requests (
S:17198     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17199     vendor_id uuid NOT NULL,
S:17200     amount_piastres integer NOT NULL,
S:17201     method text NOT NULL,
S:17202     details jsonb DEFAULT '{}'::jsonb NOT NULL,
S:17203     status text DEFAULT 'pending'::text NOT NULL,
S:17204     requested_by uuid NOT NULL,
S:17205     reviewed_by uuid,
S:17206     reviewed_at timestamp with time zone,
S:17207     paid_at timestamp with time zone,
S:17208     cancel_reason text,
S:17209     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17210     kind text DEFAULT 'withdrawal'::text NOT NULL,
S:17211     reference text,
S:17212     CONSTRAINT withdrawal_requests_amount_piastres_check CHECK ((amount_piastres > 0)),
S:17213     CONSTRAINT withdrawal_requests_kind_check CHECK ((kind = ANY (ARRAY['withdrawal'::text, 'ad_refund'::text]))),
S:17214     CONSTRAINT withdrawal_requests_method_check CHECK ((method = ANY (ARRAY['wallet'::text, 'bank'::text, 'instapay'::text]))),
S:17215     CONSTRAINT withdrawal_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'cancelled'::text])))
S:17216 );
S:29366 GRANT ALL ON TABLE public.withdrawal_requests TO authenticated;
S:29367 GRANT ALL ON TABLE public.withdrawal_requests TO service_role;
S:25218 CREATE POLICY withdrawals_vendor_read ON public.withdrawal_requests FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR ( SELECT public.has_permission('withdrawals.view'::text) AS has_permission)));
S:25212 ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;
```

## public.vendor_badges

```sql
S:17494 CREATE TABLE public.vendor_badges (
S:17495     vendor_id uuid NOT NULL,
S:17496     badge_id uuid NOT NULL,
S:17497     awarded_at timestamp with time zone DEFAULT now() NOT NULL
S:17498 );
S:29461 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_badges TO anon;
S:29462 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_badges TO authenticated;
S:29463 GRANT ALL ON TABLE public.vendor_badges TO service_role;
S:25006 CREATE POLICY vendor_badges_read ON public.vendor_badges FOR SELECT TO authenticated, anon USING (true);
S:25000 ALTER TABLE public.vendor_badges ENABLE ROW LEVEL SECURITY;
```

## public.vendor_change_requests

```sql
S:17505 CREATE TABLE public.vendor_change_requests (
S:17506     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17507     vendor_id uuid NOT NULL,
S:17508     changes jsonb NOT NULL,
S:17509     previous jsonb NOT NULL,
S:17510     status text DEFAULT 'pending'::text NOT NULL,
S:17511     reason text,
S:17512     requested_by uuid,
S:17513     reviewed_by uuid,
S:17514     reviewed_at timestamp with time zone,
S:17515     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17516     CONSTRAINT vendor_change_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
S:17517 );
S:29470 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_change_requests TO anon;
S:29471 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_change_requests TO authenticated;
S:29472 GRANT ALL ON TABLE public.vendor_change_requests TO service_role;
S:24991 CREATE POLICY vcr_read ON public.vendor_change_requests FOR SELECT TO authenticated USING ((( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR ( SELECT public.has_permission('store_changes.review'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:24992    FROM public.vendors v
S:24993   WHERE ((v.id = vendor_change_requests.vendor_id) AND (v.owner_id = auth.uid()))))));
S:25013 ALTER TABLE public.vendor_change_requests ENABLE ROW LEVEL SECURITY;
```

## public.vendor_commission_overrides

```sql
S:17524 CREATE TABLE public.vendor_commission_overrides (
S:17525     vendor_id uuid NOT NULL,
S:17526     category_id uuid NOT NULL,
S:17527     percent numeric(5,2) NOT NULL,
S:17528     CONSTRAINT vendor_commission_overrides_percent_check CHECK (((percent >= (0)::numeric) AND (percent <= (100)::numeric)))
S:17529 );
S:29479 GRANT ALL ON TABLE public.vendor_commission_overrides TO authenticated;
S:29480 GRANT ALL ON TABLE public.vendor_commission_overrides TO service_role;
S:25019 CREATE POLICY vendor_commission_admin_all ON public.vendor_commission_overrides TO authenticated USING (( SELECT public.is_admin() AS is_admin)) WITH CHECK (( SELECT public.is_admin() AS is_admin));
S:25026 ALTER TABLE public.vendor_commission_overrides ENABLE ROW LEVEL SECURITY;
```

## public.vendor_documents

```sql
S:17536 CREATE TABLE public.vendor_documents (
S:17537     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17538     vendor_id uuid NOT NULL,
S:17539     type text NOT NULL,
S:17540     bucket text DEFAULT 'documents'::text NOT NULL,
S:17541     path text NOT NULL,
S:17542     original_name text DEFAULT ''::text NOT NULL,
S:17543     mime text DEFAULT ''::text NOT NULL,
S:17544     size_bytes integer DEFAULT 0 NOT NULL,
S:17545     status text DEFAULT 'pending'::text NOT NULL,
S:17546     review_note text,
S:17547     reviewed_by uuid,
S:17548     reviewed_at timestamp with time zone,
S:17549     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17550     reject_reason text,
S:17551     "position" smallint DEFAULT 0 NOT NULL,
S:17552     CONSTRAINT vendor_documents_bucket_check CHECK ((bucket = 'documents'::text)),
S:17553     CONSTRAINT vendor_documents_position_check CHECK ((("position" = 0) OR ((type = 'national_id'::text) AND ("position" = ANY (ARRAY[1, 2]))))),
S:17554     CONSTRAINT vendor_documents_reject_reason_check CHECK (((reject_reason IS NULL) OR (reject_reason = ANY (ARRAY['blurry'::text, 'unreadable'::text, 'expired'::text, 'mismatch'::text, 'incomplete'::text, 'wrong_document'::text, 'other'::text])))),
S:17555     CONSTRAINT vendor_documents_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'verified'::text, 'rejected'::text]))),
S:17556     CONSTRAINT vendor_documents_type_check CHECK ((type = ANY (ARRAY['commercial_register'::text, 'tax_card'::text, 'national_id'::text, 'residence'::text])))
S:17557 );
S:29487 GRANT ALL ON TABLE public.vendor_documents TO service_role;
S:29488 GRANT SELECT,DELETE ON TABLE public.vendor_documents TO authenticated;
S:29495 GRANT INSERT(vendor_id) ON TABLE public.vendor_documents TO authenticated;
S:29502 GRANT INSERT(type) ON TABLE public.vendor_documents TO authenticated;
S:29509 GRANT INSERT(bucket) ON TABLE public.vendor_documents TO authenticated;
S:29516 GRANT INSERT(path),UPDATE(path) ON TABLE public.vendor_documents TO authenticated;
S:29523 GRANT INSERT(original_name),UPDATE(original_name) ON TABLE public.vendor_documents TO authenticated;
S:29530 GRANT INSERT(mime),UPDATE(mime) ON TABLE public.vendor_documents TO authenticated;
S:29537 GRANT INSERT(size_bytes),UPDATE(size_bytes) ON TABLE public.vendor_documents TO authenticated;
S:29544 GRANT INSERT("position") ON TABLE public.vendor_documents TO authenticated;
S:25038 CREATE POLICY vendor_documents_admin_read ON public.vendor_documents FOR SELECT TO authenticated USING (( SELECT public.has_permission('vendors.view'::text) AS has_permission));
S:25045 CREATE POLICY vendor_documents_owner_delete ON public.vendor_documents FOR DELETE TO authenticated USING (((status <> 'verified'::text) AND (EXISTS ( SELECT 1
S:25046    FROM public.vendors v
S:25047   WHERE ((v.id = vendor_documents.vendor_id) AND (v.owner_id = auth.uid()) AND (v.status <> 'suspended'::text))))));
S:25054 CREATE POLICY vendor_documents_owner_insert ON public.vendor_documents FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
S:25055    FROM public.vendors v
S:25056   WHERE ((v.id = vendor_documents.vendor_id) AND (v.owner_id = auth.uid()) AND (v.status <> 'suspended'::text)))));
S:25063 CREATE POLICY vendor_documents_owner_read ON public.vendor_documents FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
S:25064    FROM public.vendors v
S:25065   WHERE ((v.id = vendor_documents.vendor_id) AND (v.owner_id = auth.uid())))));
S:25032 ALTER TABLE public.vendor_documents ENABLE ROW LEVEL SECURITY;
```

## public.vendor_level_history

```sql
S:17564 CREATE TABLE public.vendor_level_history (
S:17565     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17566     vendor_id uuid NOT NULL,
S:17567     from_level uuid,
S:17568     to_level uuid NOT NULL,
S:17569     actor uuid,
S:17570     reason text,
S:17571     created_at timestamp with time zone DEFAULT now() NOT NULL
S:17572 );
S:29551 GRANT ALL ON TABLE public.vendor_level_history TO authenticated;
S:29552 GRANT ALL ON TABLE public.vendor_level_history TO service_role;
S:23899 CREATE POLICY level_history_admin_read ON public.vendor_level_history FOR SELECT TO authenticated USING ((( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:23900    FROM public.vendors v
S:23901   WHERE ((v.id = vendor_level_history.vendor_id) AND (v.owner_id = auth.uid()))))));
S:25072 ALTER TABLE public.vendor_level_history ENABLE ROW LEVEL SECURITY;
```

## public.vendor_penalties

```sql
S:17579 CREATE TABLE public.vendor_penalties (
S:17580     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17581     vendor_id uuid NOT NULL,
S:17582     source text NOT NULL,
S:17583     rule_key text,
S:17584     amount_piastres integer NOT NULL,
S:17585     reason text NOT NULL,
S:17586     reference text,
S:17587     status text DEFAULT 'applied'::text NOT NULL,
S:17588     waived_by uuid,
S:17589     waived_at timestamp with time zone,
S:17590     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17591     CONSTRAINT vendor_penalties_amount_piastres_check CHECK ((amount_piastres > 0)),
S:17592     CONSTRAINT vendor_penalties_source_check CHECK ((source = ANY (ARRAY['rule'::text, 'manual'::text]))),
S:17593     CONSTRAINT vendor_penalties_status_check CHECK ((status = ANY (ARRAY['applied'::text, 'waived'::text])))
S:17594 );
S:29559 GRANT ALL ON TABLE public.vendor_penalties TO authenticated;
S:29560 GRANT ALL ON TABLE public.vendor_penalties TO service_role;
S:24253 CREATE POLICY penalties_vendor_read ON public.vendor_penalties FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR (( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR ( SELECT public.has_permission('penalties.manage'::text) AS has_permission))));
S:25098 ALTER TABLE public.vendor_penalties ENABLE ROW LEVEL SECURITY;
```

## public.vendor_status_history

```sql
S:17601 CREATE TABLE public.vendor_status_history (
S:17602     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17603     vendor_id uuid NOT NULL,
S:17604     field text NOT NULL,
S:17605     from_value text,
S:17606     to_value text NOT NULL,
S:17607     reason text,
S:17608     actor uuid,
S:17609     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17610     CONSTRAINT vendor_status_history_field_check CHECK ((field = ANY (ARRAY['status'::text, 'verification'::text])))
S:17611 );
S:29567 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_status_history TO anon;
S:29568 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.vendor_status_history TO authenticated;
S:29569 GRANT ALL ON TABLE public.vendor_status_history TO service_role;
S:25110 CREATE POLICY vendor_status_history_read ON public.vendor_status_history FOR SELECT TO authenticated USING ((( SELECT public.has_permission('vendors.view'::text) AS has_permission) OR (EXISTS ( SELECT 1
S:25111    FROM public.vendors v
S:25112   WHERE ((v.id = vendor_status_history.vendor_id) AND (v.owner_id = auth.uid()))))));
S:25104 ALTER TABLE public.vendor_status_history ENABLE ROW LEVEL SECURITY;
```

## public.wa_senders

```sql
S:17618 CREATE TABLE public.wa_senders (
S:17619     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17620     session_id text NOT NULL,
S:17621     label text NOT NULL,
S:17622     is_default boolean DEFAULT false NOT NULL,
S:17623     is_active boolean DEFAULT true NOT NULL,
S:17624     status text,
S:17625     checked_at timestamp with time zone,
S:17626     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17627     created_by uuid,
S:17628     CONSTRAINT wa_senders_label_check CHECK (((char_length(btrim(label)) >= 1) AND (char_length(btrim(label)) <= 60))),
S:17629     CONSTRAINT wa_senders_session_id_check CHECK ((session_id ~ '^ses_[A-Za-z0-9]{4,64}$'::text))
S:17630 );
S:29576 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.wa_senders TO anon;
S:29577 GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.wa_senders TO authenticated;
S:29578 GRANT ALL ON TABLE public.wa_senders TO service_role;
S:25160 ALTER TABLE public.wa_senders ENABLE ROW LEVEL SECURITY;
```

## public.wallet_transactions

```sql
S:17637 CREATE TABLE public.wallet_transactions (
S:17638     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17639     vendor_id uuid NOT NULL,
S:17640     type text NOT NULL,
S:17641     amount_piastres bigint NOT NULL,
S:17642     reference text,
S:17643     reason text,
S:17644     order_id uuid,
S:17645     group_id uuid,
S:17646     created_by uuid,
S:17647     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17648     meta jsonb DEFAULT '{}'::jsonb NOT NULL,
S:17649     CONSTRAINT wallet_transactions_type_check CHECK ((type = ANY (ARRAY['earning'::text, 'commission'::text, 'pickup_fee'::text, 'shipping_revenue'::text, 'penalty'::text, 'ad_purchase'::text, 'withdrawal'::text, 'withdrawal_refund'::text, 'refund_clawback'::text, 'admin_adjustment'::text, 'packaging_balance'::text, 'packaging_refund'::text, 'ad_refund'::text, 'service_purchase'::text, 'service_refund'::text]))),
S:17650     CONSTRAINT wallet_tx_debit_needs_reason CHECK (((amount_piastres >= 0) OR (length(TRIM(BOTH FROM COALESCE(reason, ''::text))) > 0)))
S:17651 );
S:17652 
S:17653 ALTER TABLE ONLY public.wallet_transactions FORCE ROW LEVEL SECURITY;
S:29585 GRANT ALL ON TABLE public.wallet_transactions TO authenticated;
S:29586 GRANT ALL ON TABLE public.wallet_transactions TO service_role;
S:25172 CREATE POLICY wallet_tx_vendor_read ON public.wallet_transactions FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR (( SELECT public.has_permission('withdrawals.view'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission))));
S:25166 ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
```

## public.wallets

```sql
S:17660 CREATE TABLE public.wallets (
S:17661     vendor_id uuid NOT NULL,
S:17662     available_piastres bigint DEFAULT 0 NOT NULL,
S:17663     pending_piastres bigint DEFAULT 0 NOT NULL,
S:17664     updated_at timestamp with time zone DEFAULT now() NOT NULL
S:17665 );
S:29593 GRANT ALL ON TABLE public.wallets TO authenticated;
S:29594 GRANT ALL ON TABLE public.wallets TO service_role;
S:25185 CREATE POLICY wallets_vendor_read ON public.wallets FOR SELECT TO authenticated USING (((vendor_id = public.own_vendor_id()) OR (( SELECT public.has_permission('withdrawals.view'::text) AS has_permission) OR ( SELECT public.has_permission('vendors.view'::text) AS has_permission))));
S:25179 ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
```

## public.wishlist_items

```sql
S:17672 CREATE TABLE public.wishlist_items (
S:17673     user_id uuid NOT NULL,
S:17674     product_id uuid NOT NULL,
S:17675     created_at timestamp with time zone DEFAULT now() NOT NULL
S:17676 );
S:29601 GRANT ALL ON TABLE public.wishlist_items TO service_role;
S:29602 GRANT SELECT,DELETE ON TABLE public.wishlist_items TO authenticated;
S:25192 CREATE POLICY wishlist_delete_own ON public.wishlist_items FOR DELETE TO authenticated USING ((user_id = auth.uid()));
S:25205 CREATE POLICY wishlist_select_own ON public.wishlist_items FOR SELECT TO authenticated USING ((user_id = auth.uid()));
S:25199 ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;
```

## storage.buckets

```sql
S:17683 CREATE TABLE storage.buckets (
S:17684     id text NOT NULL,
S:17685     name text NOT NULL,
S:17686     owner uuid,
S:17687     created_at timestamp with time zone DEFAULT now(),
S:17688     updated_at timestamp with time zone DEFAULT now(),
S:17689     public boolean DEFAULT false,
S:17690     avif_autodetection boolean DEFAULT false,
S:17691     file_size_limit bigint,
S:17692     allowed_mime_types text[],
S:17693     owner_id text,
S:17694     type storage.buckettype DEFAULT 'STANDARD'::storage.buckettype NOT NULL,
S:17695     versioning_status text DEFAULT 'DISABLED'::text NOT NULL,
S:17696     lifecycle_configuration jsonb,
S:17697     lifecycle_configuration_generation uuid,
S:17698     CONSTRAINT buckets_lifecycle_configuration_pair_check CHECK (((lifecycle_configuration IS NULL) = (lifecycle_configuration_generation IS NULL))),
S:17699     CONSTRAINT buckets_lifecycle_configuration_shape_check CHECK (((lifecycle_configuration IS NULL) OR ((jsonb_typeof(lifecycle_configuration) = 'object'::text) AND (lifecycle_configuration ? 'rules'::text) AND
S:17700 CASE
S:17701     WHEN (jsonb_typeof((lifecycle_configuration -> 'rules'::text)) = 'array'::text) THEN ((jsonb_array_length((lifecycle_configuration -> 'rules'::text)) >= 1) AND (jsonb_array_length((lifecycle_configuration -> 'rules'::text)) <= 1000))
S:17702     ELSE false
S:17703 END))),
S:17704     CONSTRAINT buckets_lifecycle_configuration_standard_only_check CHECK (((type = 'STANDARD'::storage.buckettype) OR ((lifecycle_configuration IS NULL) AND (lifecycle_configuration_generation IS NULL)))),
S:17705     CONSTRAINT buckets_versioning_standard_only_check CHECK (((type = 'STANDARD'::storage.buckettype) OR (versioning_status = 'DISABLED'::text))),
S:17706     CONSTRAINT buckets_versioning_status_check CHECK ((versioning_status = ANY (ARRAY['DISABLED'::text, 'ENABLED'::text, 'SUSPENDED'::text])))
S:17707 );
S:29609 GRANT ALL ON TABLE storage.buckets TO postgres WITH GRANT OPTION;
S:29610 GRANT ALL ON TABLE storage.buckets TO service_role;
S:29611 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.buckets TO authenticated;
S:29612 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.buckets TO anon;
S:25225 ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
```

## storage.buckets_analytics

```sql
S:17721 CREATE TABLE storage.buckets_analytics (
S:17722     name text NOT NULL,
S:17723     type storage.buckettype DEFAULT 'ANALYTICS'::storage.buckettype NOT NULL,
S:17724     format text DEFAULT 'ICEBERG'::text NOT NULL,
S:17725     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17726     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17727     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17728     deleted_at timestamp with time zone
S:17729 );
S:29619 GRANT ALL ON TABLE storage.buckets_analytics TO service_role;
S:29620 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.buckets_analytics TO authenticated;
S:29621 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.buckets_analytics TO anon;
S:25231 ALTER TABLE storage.buckets_analytics ENABLE ROW LEVEL SECURITY;
```

## storage.buckets_vectors

```sql
S:17736 CREATE TABLE storage.buckets_vectors (
S:17737     id text NOT NULL,
S:17738     type storage.buckettype DEFAULT 'VECTOR'::storage.buckettype NOT NULL,
S:17739     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17740     updated_at timestamp with time zone DEFAULT now() NOT NULL
S:17741 );
S:29628 GRANT SELECT ON TABLE storage.buckets_vectors TO service_role;
S:29629 GRANT SELECT ON TABLE storage.buckets_vectors TO anon;
S:29630 GRANT SELECT ON TABLE storage.buckets_vectors TO authenticated;
S:25237 ALTER TABLE storage.buckets_vectors ENABLE ROW LEVEL SECURITY;
```

## storage.iceberg_namespaces

```sql
S:17748 CREATE TABLE storage.iceberg_namespaces (
S:17749     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17750     bucket_name text NOT NULL,
S:17751     name text NOT NULL COLLATE pg_catalog."C",
S:17752     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17753     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17754     metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
S:17755     catalog_id uuid NOT NULL
S:17756 );
S:29637 GRANT ALL ON TABLE storage.iceberg_namespaces TO service_role;
S:29638 GRANT SELECT ON TABLE storage.iceberg_namespaces TO authenticated;
S:29639 GRANT SELECT ON TABLE storage.iceberg_namespaces TO anon;
S:25257 ALTER TABLE storage.iceberg_namespaces ENABLE ROW LEVEL SECURITY;
```

## storage.iceberg_tables

```sql
S:17763 CREATE TABLE storage.iceberg_tables (
S:17764     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17765     namespace_id uuid NOT NULL,
S:17766     bucket_name text NOT NULL,
S:17767     name text NOT NULL COLLATE pg_catalog."C",
S:17768     location text NOT NULL,
S:17769     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17770     updated_at timestamp with time zone DEFAULT now() NOT NULL,
S:17771     remote_table_id text,
S:17772     shard_key text,
S:17773     shard_id text,
S:17774     catalog_id uuid NOT NULL
S:17775 );
S:29646 GRANT ALL ON TABLE storage.iceberg_tables TO service_role;
S:29647 GRANT SELECT ON TABLE storage.iceberg_tables TO authenticated;
S:29648 GRANT SELECT ON TABLE storage.iceberg_tables TO anon;
S:25263 ALTER TABLE storage.iceberg_tables ENABLE ROW LEVEL SECURITY;
```

## storage.migrations

```sql
S:17782 CREATE TABLE storage.migrations (
S:17783     id integer NOT NULL,
S:17784     name character varying(100) NOT NULL,
S:17785     hash character varying(40) NOT NULL,
S:17786     executed_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
S:17787 );
S:25297 ALTER TABLE storage.migrations ENABLE ROW LEVEL SECURITY;
```

## storage.objects

```sql
S:17794 CREATE TABLE storage.objects (
S:17795     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17796     bucket_id text,
S:17797     name text,
S:17798     owner uuid,
S:17799     created_at timestamp with time zone DEFAULT now(),
S:17800     updated_at timestamp with time zone DEFAULT now(),
S:17801     last_accessed_at timestamp with time zone DEFAULT now(),
S:17802     metadata jsonb,
S:17803     path_tokens text[] GENERATED ALWAYS AS (string_to_array(name, '/'::text)) STORED,
S:17804     version text,
S:17805     owner_id text,
S:17806     user_metadata jsonb,
S:17807     archived_at timestamp with time zone,
S:17808     is_delete_marker boolean DEFAULT false NOT NULL,
S:17809     is_versioned boolean DEFAULT false NOT NULL
S:17810 );
S:29655 GRANT ALL ON TABLE storage.objects TO postgres WITH GRANT OPTION;
S:29656 GRANT ALL ON TABLE storage.objects TO service_role;
S:29657 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.objects TO authenticated;
S:29658 GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE storage.objects TO anon;
S:25243 CREATE POLICY documents_admin_read ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'documents'::text) AND public.has_permission('vendors.view'::text)));
S:25250 CREATE POLICY documents_owner_read ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'documents'::text) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text)));
S:25269 CREATE POLICY media_owner_delete ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = ANY (ARRAY['media'::text, 'documents'::text])) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text)));
S:25276 CREATE POLICY media_owner_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = ANY (ARRAY['media'::text, 'documents'::text])) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text)));
S:25283 CREATE POLICY media_owner_update ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = ANY (ARRAY['media'::text, 'documents'::text])) AND ((storage.foldername(name))[1] = 'u'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text)));
S:25290 CREATE POLICY media_public_read ON storage.objects FOR SELECT USING ((bucket_id = 'media'::text));
S:25303 ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
```

## storage.s3_multipart_uploads

```sql
S:17824 CREATE TABLE storage.s3_multipart_uploads (
S:17825     id text NOT NULL,
S:17826     in_progress_size bigint DEFAULT 0 NOT NULL,
S:17827     upload_signature text NOT NULL,
S:17828     bucket_id text NOT NULL,
S:17829     key text NOT NULL COLLATE pg_catalog."C",
S:17830     version text NOT NULL,
S:17831     owner_id text,
S:17832     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17833     user_metadata jsonb,
S:17834     metadata jsonb
S:17835 );
S:29665 GRANT ALL ON TABLE storage.s3_multipart_uploads TO service_role;
S:29666 GRANT SELECT ON TABLE storage.s3_multipart_uploads TO authenticated;
S:29667 GRANT SELECT ON TABLE storage.s3_multipart_uploads TO anon;
S:25309 ALTER TABLE storage.s3_multipart_uploads ENABLE ROW LEVEL SECURITY;
```

## storage.s3_multipart_uploads_parts

```sql
S:17842 CREATE TABLE storage.s3_multipart_uploads_parts (
S:17843     id uuid DEFAULT gen_random_uuid() NOT NULL,
S:17844     upload_id text NOT NULL,
S:17845     size bigint DEFAULT 0 NOT NULL,
S:17846     part_number integer NOT NULL,
S:17847     bucket_id text NOT NULL,
S:17848     key text NOT NULL COLLATE pg_catalog."C",
S:17849     etag text NOT NULL,
S:17850     owner_id text,
S:17851     version text NOT NULL,
S:17852     created_at timestamp with time zone DEFAULT now() NOT NULL
S:17853 );
S:29674 GRANT ALL ON TABLE storage.s3_multipart_uploads_parts TO service_role;
S:29675 GRANT SELECT ON TABLE storage.s3_multipart_uploads_parts TO authenticated;
S:29676 GRANT SELECT ON TABLE storage.s3_multipart_uploads_parts TO anon;
S:25315 ALTER TABLE storage.s3_multipart_uploads_parts ENABLE ROW LEVEL SECURITY;
```

## storage.vector_indexes

```sql
S:17860 CREATE TABLE storage.vector_indexes (
S:17861     id text DEFAULT gen_random_uuid() NOT NULL,
S:17862     name text NOT NULL COLLATE pg_catalog."C",
S:17863     bucket_id text NOT NULL,
S:17864     data_type text NOT NULL,
S:17865     dimension integer NOT NULL,
S:17866     distance_metric text NOT NULL,
S:17867     metadata_configuration jsonb,
S:17868     created_at timestamp with time zone DEFAULT now() NOT NULL,
S:17869     updated_at timestamp with time zone DEFAULT now() NOT NULL
S:17870 );
S:29683 GRANT SELECT ON TABLE storage.vector_indexes TO service_role;
S:29684 GRANT SELECT ON TABLE storage.vector_indexes TO anon;
S:29685 GRANT SELECT ON TABLE storage.vector_indexes TO authenticated;
S:25321 ALTER TABLE storage.vector_indexes ENABLE ROW LEVEL SECURITY;
```

## public.ar_norm — S:58

```sql
S:58 CREATE FUNCTION public.ar_norm(txt text) RETURNS text
S:59     LANGUAGE sql IMMUTABLE PARALLEL SAFE
S:60     AS $$
S:61   select btrim(regexp_replace(
S:25349 GRANT ALL ON FUNCTION public.ar_norm(txt text) TO anon;
S:25350 GRANT ALL ON FUNCTION public.ar_norm(txt text) TO authenticated;
S:25351 GRANT ALL ON FUNCTION public.ar_norm(txt text) TO service_role;
```

## public.audit_row_change — S:78

```sql
S:78 CREATE FUNCTION public.audit_row_change() RETURNS trigger
S:79     LANGUAGE plpgsql SECURITY DEFINER
S:80     SET search_path TO 'public'
S:81     AS $$
S:87     auth.uid(),
S:25358 GRANT ALL ON FUNCTION public.audit_row_change() TO anon;
S:25359 GRANT ALL ON FUNCTION public.audit_row_change() TO authenticated;
S:25360 GRANT ALL ON FUNCTION public.audit_row_change() TO service_role;
```

## public.c_scope_ok — S:105

```sql
S:105 CREATE FUNCTION public.c_scope_ok(p_coupon_id uuid, v_line jsonb) RETURNS boolean
S:106     LANGUAGE sql STABLE SECURITY DEFINER
S:107     SET search_path TO 'public'
S:108     AS $$
S:25367 REVOKE ALL ON FUNCTION public.c_scope_ok(p_coupon_id uuid, v_line jsonb) FROM PUBLIC;
S:25368 GRANT ALL ON FUNCTION public.c_scope_ok(p_coupon_id uuid, v_line jsonb) TO authenticated;
S:25369 GRANT ALL ON FUNCTION public.c_scope_ok(p_coupon_id uuid, v_line jsonb) TO service_role;
```

## public.can_edit_email_templates — S:133

```sql
S:133 CREATE FUNCTION public.can_edit_email_templates() RETURNS boolean
S:134     LANGUAGE sql STABLE SECURITY DEFINER
S:135     SET search_path TO 'public'
S:136     AS $$
S:137   select public.has_permission('settings.email_templates') or public.has_permission('settings.manage');
S:25376 REVOKE ALL ON FUNCTION public.can_edit_email_templates() FROM PUBLIC;
S:25377 GRANT ALL ON FUNCTION public.can_edit_email_templates() TO anon;
S:25378 GRANT ALL ON FUNCTION public.can_edit_email_templates() TO authenticated;
S:25379 GRANT ALL ON FUNCTION public.can_edit_email_templates() TO service_role;
```

## public.current_role_slug — S:145

```sql
S:145 CREATE FUNCTION public.current_role_slug() RETURNS text
S:146     LANGUAGE sql STABLE SECURITY DEFINER
S:147     SET search_path TO 'public'
S:148     AS $$
S:149   select role from public.profiles where id = auth.uid();
S:25386 GRANT ALL ON FUNCTION public.current_role_slug() TO anon;
S:25387 GRANT ALL ON FUNCTION public.current_role_slug() TO authenticated;
S:25388 GRANT ALL ON FUNCTION public.current_role_slug() TO service_role;
```

## public.email_content_valid — S:157

```sql
S:157 CREATE FUNCTION public.email_content_valid(p_content jsonb, p_variables jsonb) RETURNS boolean
S:158     LANGUAGE plpgsql IMMUTABLE
S:159     SET search_path TO 'public'
S:160     AS $_$
S:163   if jsonb_typeof(p_content) <> 'object' or not p_content ?& array['ar','en']
S:166     if jsonb_typeof(c) <> 'object' or not c ?& array['subject','preheader','heading','body','details','buttonLabel','buttonUrl','note','code']
S:170       if jsonb_typeof(c->k) <> 'string' or length(c->>k)>max_length then return false; end if;
S:172     if trim(c->>'subject')='' or trim(c->>'heading')='' or trim(c->>'body')='' then return false; end if;
S:173     if jsonb_typeof(c->'details') <> 'array' or jsonb_array_length(c->'details')>12 then return false; end if;
S:175       if jsonb_typeof(d) <> 'object' or jsonb_typeof(d->'label') <> 'string' or jsonb_typeof(d->'value') <> 'string'
S:179     if (trim(c->>'buttonLabel')='') <> (trim(c->>'buttonUrl')='') then return false; end if;
S:181     if s<>'' and s !~ '^https://' and s !~ '^\{\{\s*\w+\s*\}\}$' then return false; end if;
S:183       if not p_variables ? token then return false; end if;
S:25395 REVOKE ALL ON FUNCTION public.email_content_valid(p_content jsonb, p_variables jsonb) FROM PUBLIC;
S:25396 GRANT ALL ON FUNCTION public.email_content_valid(p_content jsonb, p_variables jsonb) TO anon;
S:25397 GRANT ALL ON FUNCTION public.email_content_valid(p_content jsonb, p_variables jsonb) TO authenticated;
S:25398 GRANT ALL ON FUNCTION public.email_content_valid(p_content jsonb, p_variables jsonb) TO service_role;
```

## public.fn_accept_legal — S:195

```sql
S:195 CREATE FUNCTION public.fn_accept_legal(p_kind text, p_version text, p_context text DEFAULT 'gate'::text, p_signature text DEFAULT NULL::text, p_ip text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text) RETURNS jsonb
S:196     LANGUAGE plpgsql SECURITY DEFINER
S:197     SET search_path TO 'public'
S:198     AS $$
S:200   v_uid uuid := auth.uid();
S:202   v_vendor uuid := public.own_vendor_id();
S:204   if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'auth_required'); end if;
S:206   if not found then return jsonb_build_object('ok', false, 'reason', 'no_document'); end if;
S:207   if p_version is distinct from v_doc.version then return jsonb_build_object('ok', false, 'reason', 'version_changed'); end if;
S:208   if p_context not in ('signup', 'gate', 'vendor_onboarding') then return jsonb_build_object('ok', false, 'reason', 'bad_context'); end if;
S:209   if p_kind = 'seller_agreement' then
S:210     if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'not_a_seller'); end if;
S:211     if length(trim(coalesce(p_signature, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'signature_required'); end if;
S:217   if p_kind = 'seller_agreement' then
S:25405 REVOKE ALL ON FUNCTION public.fn_accept_legal(p_kind text, p_version text, p_context text, p_signature text, p_ip text, p_user_agent text) FROM PUBLIC;
S:25406 GRANT ALL ON FUNCTION public.fn_accept_legal(p_kind text, p_version text, p_context text, p_signature text, p_ip text, p_user_agent text) TO authenticated;
S:25407 GRANT ALL ON FUNCTION public.fn_accept_legal(p_kind text, p_version text, p_context text, p_signature text, p_ip text, p_user_agent text) TO service_role;
```

## public.fn_ad_event — S:231

```sql
S:231 CREATE FUNCTION public.fn_ad_event(p_campaign uuid, p_kind text) RETURNS void
S:232     LANGUAGE plpgsql SECURITY DEFINER
S:233     SET search_path TO 'public'
S:234     AS $$
S:236   if p_kind = 'view' then
S:240   elsif p_kind = 'click' then
S:25414 REVOKE ALL ON FUNCTION public.fn_ad_event(p_campaign uuid, p_kind text) FROM PUBLIC;
S:25415 GRANT ALL ON FUNCTION public.fn_ad_event(p_campaign uuid, p_kind text) TO service_role;
```

## public.fn_ad_package_price — S:287

```sql
S:287 CREATE FUNCTION public.fn_ad_package_price(p public.ad_packages) RETURNS integer
S:288     LANGUAGE sql STABLE
S:289     AS $$
S:290   select case when p.discount_percent > 0 and (p.discount_ends_at is null or p.discount_ends_at > now())
S:25431 GRANT ALL ON FUNCTION public.fn_ad_package_price(p public.ad_packages) TO anon;
S:25432 GRANT ALL ON FUNCTION public.fn_ad_package_price(p public.ad_packages) TO authenticated;
S:25433 GRANT ALL ON FUNCTION public.fn_ad_package_price(p public.ad_packages) TO service_role;
```

## public.fn_admin_accept_brand — S:299

```sql
S:299 CREATE FUNCTION public.fn_admin_accept_brand(p_brand uuid, p_name_ar text, p_name_en text, p_thumb_path text, p_description_ar text, p_description_en text, p_country_ar text, p_country_en text, p_founded_year integer, p_category_ids uuid[]) RETURNS jsonb
S:300     LANGUAGE plpgsql SECURITY DEFINER
S:301     SET search_path TO 'public'
S:302     AS $$
S:310   if not (public.has_catalog('brands') or public.has_permission('products.review')) then
S:311     raise exception 'not allowed: catalog permission required' using errcode = '42501';
S:315   if v_brand.id is null then
S:318   if v_brand.review_status <> 'pending' then
S:321   if char_length(v_ar) < 2 or char_length(v_ar) > 60
S:325   if exists (
S:337   if v_slug_en <> '' and exists (
S:342   if v_slug_en = '' then v_slug_en := v_brand.slug_en; end if;
S:345   if v_slug_ar <> '' and exists (
S:350   if v_slug_ar = '' then v_slug_ar := v_brand.slug_ar; end if;
S:369   if coalesce(cardinality(p_category_ids), 0) > 0 then
S:380   values (auth.uid(), 'brand.accepted', 'brands', v_brand.id::text,
S:383   if v_brand.proposed_by is not null then
S:25440 REVOKE ALL ON FUNCTION public.fn_admin_accept_brand(p_brand uuid, p_name_ar text, p_name_en text, p_thumb_path text, p_description_ar text, p_description_en text, p_country_ar text, p_country_en text, p_founded_year integer, p_category_ids uuid[]) FROM PUBLIC;
S:25441 GRANT ALL ON FUNCTION public.fn_admin_accept_brand(p_brand uuid, p_name_ar text, p_name_en text, p_thumb_path text, p_description_ar text, p_description_en text, p_country_ar text, p_country_en text, p_founded_year integer, p_category_ids uuid[]) TO authenticated;
S:25442 GRANT ALL ON FUNCTION public.fn_admin_accept_brand(p_brand uuid, p_name_ar text, p_name_en text, p_thumb_path text, p_description_ar text, p_description_en text, p_country_ar text, p_country_en text, p_founded_year integer, p_category_ids uuid[]) TO service_role;
```

## public.fn_admin_add_slug_redirect — S:396

```sql
S:396 CREATE FUNCTION public.fn_admin_add_slug_redirect(p_kind text, p_old_ar text, p_old_en text, p_new_ar text, p_new_en text) RETURNS jsonb
S:397     LANGUAGE plpgsql SECURITY DEFINER
S:398     SET search_path TO 'public'
S:399     AS $$
S:401   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:402   if p_kind not in ('page','post') then return jsonb_build_object('ok', false, 'reason', 'bad_kind'); end if;
S:403   if coalesce(p_old_ar,'') = '' or coalesce(p_new_ar,'') = '' then
S:406   if p_old_ar = p_new_ar and p_old_en = p_new_en then
S:410   values (p_kind, p_old_ar, p_old_en, p_new_ar, p_new_en, auth.uid());
S:25449 REVOKE ALL ON FUNCTION public.fn_admin_add_slug_redirect(p_kind text, p_old_ar text, p_old_en text, p_new_ar text, p_new_en text) FROM PUBLIC;
S:25450 GRANT ALL ON FUNCTION public.fn_admin_add_slug_redirect(p_kind text, p_old_ar text, p_old_en text, p_new_ar text, p_new_en text) TO authenticated;
S:25451 GRANT ALL ON FUNCTION public.fn_admin_add_slug_redirect(p_kind text, p_old_ar text, p_old_en text, p_new_ar text, p_new_en text) TO service_role;
```

## public.fn_admin_adjust_wallet — S:422

```sql
S:422 CREATE FUNCTION public.fn_admin_adjust_wallet(p_vendor_id uuid, p_amount_piastres bigint, p_reason text, p_reference text DEFAULT NULL::text) RETURNS jsonb
S:423     LANGUAGE plpgsql SECURITY DEFINER
S:424     SET search_path TO 'public'
S:425     AS $$
S:427   if not public.has_permission('withdrawals.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:428   if p_amount_piastres is null or p_amount_piastres = 0 then
S:431   if p_reason is null or length(trim(p_reason)) < 3 then
S:434   if not exists (select 1 from public.vendors where id = p_vendor_id) then
S:25458 REVOKE ALL ON FUNCTION public.fn_admin_adjust_wallet(p_vendor_id uuid, p_amount_piastres bigint, p_reason text, p_reference text) FROM PUBLIC;
S:25459 GRANT ALL ON FUNCTION public.fn_admin_adjust_wallet(p_vendor_id uuid, p_amount_piastres bigint, p_reason text, p_reference text) TO authenticated;
S:25460 GRANT ALL ON FUNCTION public.fn_admin_adjust_wallet(p_vendor_id uuid, p_amount_piastres bigint, p_reason text, p_reference text) TO service_role;
```

## public.fn_admin_apply_penalty — S:450

```sql
S:450 CREATE FUNCTION public.fn_admin_apply_penalty(p_vendor_id uuid, p_amount_piastres integer, p_reason text, p_rule_key text DEFAULT NULL::text) RETURNS jsonb
S:451     LANGUAGE plpgsql SECURITY DEFINER
S:452     SET search_path TO 'public'
S:453     AS $$
S:456   if not public.has_permission('penalties.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:457   if p_amount_piastres is null or p_amount_piastres <= 0 then
S:460   if p_reason is null or length(trim(p_reason)) < 3 then
S:25467 REVOKE ALL ON FUNCTION public.fn_admin_apply_penalty(p_vendor_id uuid, p_amount_piastres integer, p_reason text, p_rule_key text) FROM PUBLIC;
S:25468 GRANT ALL ON FUNCTION public.fn_admin_apply_penalty(p_vendor_id uuid, p_amount_piastres integer, p_reason text, p_rule_key text) TO authenticated;
S:25469 GRANT ALL ON FUNCTION public.fn_admin_apply_penalty(p_vendor_id uuid, p_amount_piastres integer, p_reason text, p_rule_key text) TO service_role;
```

## public.fn_admin_archive_product — S:492

```sql
S:492 CREATE FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text) RETURNS jsonb
S:493     LANGUAGE plpgsql SECURITY DEFINER
S:494     SET search_path TO 'public'
S:495     AS $$
S:498   if not public.has_permission('products.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:500   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:25476 REVOKE ALL ON FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text) FROM PUBLIC;
S:25477 GRANT ALL ON FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text) TO authenticated;
S:25478 GRANT ALL ON FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text) TO service_role;
```

## public.fn_admin_bulk_order_status — S:513

```sql
S:513 CREATE FUNCTION public.fn_admin_bulk_order_status(p_order_ids uuid[], p_status text, p_reason text) RETURNS jsonb
S:514     LANGUAGE plpgsql SECURITY DEFINER
S:515     SET search_path TO 'public'
S:516     AS $$
S:519   if not public.has_permission('orders.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:520   if p_status not in ('processing','completed','cancelled') then
S:523   if p_reason is null or length(trim(p_reason)) < 3 then
S:528       if p_status = 'cancelled' then
S:25485 REVOKE ALL ON FUNCTION public.fn_admin_bulk_order_status(p_order_ids uuid[], p_status text, p_reason text) FROM PUBLIC;
S:25486 GRANT ALL ON FUNCTION public.fn_admin_bulk_order_status(p_order_ids uuid[], p_status text, p_reason text) TO authenticated;
S:25487 GRANT ALL ON FUNCTION public.fn_admin_bulk_order_status(p_order_ids uuid[], p_status text, p_reason text) TO service_role;
```

## public.fn_admin_clear_commission — S:549

```sql
S:549 CREATE FUNCTION public.fn_admin_clear_commission(p_category uuid) RETURNS jsonb
S:550     LANGUAGE plpgsql SECURITY DEFINER
S:551     SET search_path TO 'public'
S:552     AS $$
S:555   if not public.is_admin() then
S:556     raise exception 'forbidden_admin_only' using errcode = '42501';
S:561   values (auth.uid(), 'admin.commission.cleared', 'category_commissions', p_category::text,
S:25494 REVOKE ALL ON FUNCTION public.fn_admin_clear_commission(p_category uuid) FROM PUBLIC;
S:25495 GRANT ALL ON FUNCTION public.fn_admin_clear_commission(p_category uuid) TO authenticated;
S:25496 GRANT ALL ON FUNCTION public.fn_admin_clear_commission(p_category uuid) TO service_role;
```

## public.fn_admin_commission_for — S:571

```sql
S:571 CREATE FUNCTION public.fn_admin_commission_for(p_vendor uuid, p_leaf uuid) RETURNS jsonb
S:572     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:573     SET search_path TO 'public'
S:574     AS $$
S:580   if not (public.is_admin() or exists (select 1 from public.profiles where id = auth.uid() and role = 'staff' and status <> 'blocked')) then
S:581     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:586   if v_found is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:588   if p_leaf is not null then
S:600   if v_override is not null then v_base := v_override; v_source := 'vendor_category'; v_from := v_override_cat;
S:601   elsif v_mode = 'fixed' and v_fixed is not null then v_base := v_fixed; v_source := 'vendor_fixed';
S:602   elsif v_cat_pct is not null then v_base := v_cat_pct; v_source := case when v_cat_from = p_leaf then 'category' else 'parent_category' end; v_from := v_cat_from;
S:603   elsif v_level_pct is not null then v_base := v_level_pct; v_source := 'level';
S:25503 REVOKE ALL ON FUNCTION public.fn_admin_commission_for(p_vendor uuid, p_leaf uuid) FROM PUBLIC;
S:25504 GRANT ALL ON FUNCTION public.fn_admin_commission_for(p_vendor uuid, p_leaf uuid) TO authenticated;
S:25505 GRANT ALL ON FUNCTION public.fn_admin_commission_for(p_vendor uuid, p_leaf uuid) TO service_role;
```

## public.fn_admin_create_packaging_return — S:625

```sql
S:625 CREATE FUNCTION public.fn_admin_create_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) RETURNS jsonb
S:626     LANGUAGE plpgsql SECURITY DEFINER
S:627     SET search_path TO 'public'
S:628     AS $$
S:631   if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:633   if not (v_res->>'ok')::boolean then return v_res; end if;
S:25512 REVOKE ALL ON FUNCTION public.fn_admin_create_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) FROM PUBLIC;
S:25513 GRANT ALL ON FUNCTION public.fn_admin_create_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) TO authenticated;
S:25514 GRANT ALL ON FUNCTION public.fn_admin_create_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) TO service_role;
```

## public.fn_admin_create_return — S:643

```sql
S:643 CREATE FUNCTION public.fn_admin_create_return(p_order_id uuid, p_payload jsonb) RETURNS jsonb
S:644     LANGUAGE plpgsql SECURITY DEFINER
S:645     SET search_path TO 'public'
S:646     AS $$
S:654   if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:656   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:657   if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
S:664           'pending_admin', 'admin', auth.uid())
S:670     if v_state is null or not exists (select 1 from public.order_items
S:672       raise exception 'item_not_in_order' using errcode = 'P0001';
S:674     if v_qty <= 0 or v_qty > (v_state->>'qty_left')::int then
S:675       raise exception 'qty_exceeded' using errcode = 'P0001';
S:678     if v_reason not in ('defect', 'wrong_item', 'damaged', 'not_received', 'change_of_mind') then
S:679       raise exception 'bad_reason' using errcode = 'P0001';
S:691   values (p_order_id, v_order.status, 'return_created_by_admin', auth.uid());
S:25521 REVOKE ALL ON FUNCTION public.fn_admin_create_return(p_order_id uuid, p_payload jsonb) FROM PUBLIC;
S:25522 GRANT ALL ON FUNCTION public.fn_admin_create_return(p_order_id uuid, p_payload jsonb) TO authenticated;
S:25523 GRANT ALL ON FUNCTION public.fn_admin_create_return(p_order_id uuid, p_payload jsonb) TO service_role;
```

## public.fn_admin_create_role — S:709

```sql
S:709 CREATE FUNCTION public.fn_admin_create_role(p_name_ar text, p_name_en text, p_permissions jsonb) RETURNS jsonb
S:710     LANGUAGE plpgsql SECURITY DEFINER
S:711     SET search_path TO 'public'
S:712     AS $_$
S:715   if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:716   if coalesce(length(trim(p_name_ar)), 0) < 2 or coalesce(length(trim(p_name_en)), 0) < 2 then
S:25530 GRANT ALL ON FUNCTION public.fn_admin_create_role(p_name_ar text, p_name_en text, p_permissions jsonb) TO anon;
S:25531 GRANT ALL ON FUNCTION public.fn_admin_create_role(p_name_ar text, p_name_en text, p_permissions jsonb) TO authenticated;
S:25532 GRANT ALL ON FUNCTION public.fn_admin_create_role(p_name_ar text, p_name_en text, p_permissions jsonb) TO service_role;
```

## public.fn_admin_customer_overview — S:733

```sql
S:733 CREATE FUNCTION public.fn_admin_customer_overview(p_user uuid) RETURNS jsonb
S:734     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:735     SET search_path TO 'public'
S:736     AS $$
S:738   if not public.has_permission('users.view') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:25539 REVOKE ALL ON FUNCTION public.fn_admin_customer_overview(p_user uuid) FROM PUBLIC;
S:25540 GRANT ALL ON FUNCTION public.fn_admin_customer_overview(p_user uuid) TO authenticated;
S:25541 GRANT ALL ON FUNCTION public.fn_admin_customer_overview(p_user uuid) TO service_role;
```

## public.fn_admin_customer_wallet — S:762

```sql
S:762 CREATE FUNCTION public.fn_admin_customer_wallet(p_user uuid) RETURNS jsonb
S:763     LANGUAGE plpgsql SECURITY DEFINER
S:764     SET search_path TO 'public'
S:765     AS $$
S:768   if not public.has_permission('refunds.view') then
S:769     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:773   if v_profile.id is null then
S:25548 REVOKE ALL ON FUNCTION public.fn_admin_customer_wallet(p_user uuid) FROM PUBLIC;
S:25549 GRANT ALL ON FUNCTION public.fn_admin_customer_wallet(p_user uuid) TO authenticated;
S:25550 GRANT ALL ON FUNCTION public.fn_admin_customer_wallet(p_user uuid) TO service_role;
```

## public.fn_admin_customer_wallets — S:806

```sql
S:806 CREATE FUNCTION public.fn_admin_customer_wallets(p_search text DEFAULT NULL::text, p_page integer DEFAULT 1) RETURNS jsonb
S:807     LANGUAGE plpgsql SECURITY DEFINER
S:808     SET search_path TO 'public'
S:809     AS $$
S:817   if not public.has_permission('refunds.view') then
S:818     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:25557 REVOKE ALL ON FUNCTION public.fn_admin_customer_wallets(p_search text, p_page integer) FROM PUBLIC;
S:25558 GRANT ALL ON FUNCTION public.fn_admin_customer_wallets(p_search text, p_page integer) TO authenticated;
S:25559 GRANT ALL ON FUNCTION public.fn_admin_customer_wallets(p_search text, p_page integer) TO service_role;
```

## public.fn_admin_dashboard — S:855

```sql
S:855 CREATE FUNCTION public.fn_admin_dashboard(p_days integer DEFAULT 30) RETURNS jsonb
S:856     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:857     SET search_path TO 'public'
S:858     AS $$
S:866   if not public.is_admin() then
S:867     raise exception 'not allowed: admins only' using errcode = '42501';
S:25566 REVOKE ALL ON FUNCTION public.fn_admin_dashboard(p_days integer) FROM PUBLIC;
S:25567 GRANT ALL ON FUNCTION public.fn_admin_dashboard(p_days integer) TO authenticated;
S:25568 GRANT ALL ON FUNCTION public.fn_admin_dashboard(p_days integer) TO service_role;
```

## public.fn_admin_decide_ad_order — S:1021

```sql
S:1021 CREATE FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text DEFAULT NULL::text, p_refund_method text DEFAULT 'wallet'::text, p_banners jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
S:1022     LANGUAGE plpgsql SECURITY DEFINER
S:1023     SET search_path TO 'public'
S:1024     AS $_$
S:1030   if not (public.is_admin() or public.has_permission('ads.manage')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1032   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1033   if v_order.status <> 'in_review' then return jsonb_build_object('ok', false, 'reason', 'not_in_review'); end if;
S:1037   if p_decision = 'approve' then
S:1046       if v_place.kind = 'banner' then
S:1050         if v_bplace is null or v_bplace not in ('hero', 'after_brands', 'after_categories', 'after_best', 'after_best_selling',
S:1052           raise exception 'banner_placement_required' using errcode = 'P0001';
S:1055         if v_bplace = 'category' and (v_bcat is null or not exists (select 1 from public.categories c where c.id = v_bcat and c.deleted_at is null)) then
S:1056           raise exception 'banner_category_required' using errcode = 'P0001';
S:1058         if nullif(v_b->>'banner_id', '') is not null then
S:1064           if v_banner is null then raise exception 'banner_not_found' using errcode = 'P0001'; end if;
S:1067           if v_img is null or v_img !~ '^(u/[0-9a-fA-F-]{36}|banners)/[A-Za-z0-9._-]+$' then
S:1068             raise exception 'banner_image_required' using errcode = 'P0001';
S:1082           coalesce((v_a->>'position')::int, v_pos), case when v_place.kind = 'product_page' then v_limit end, v_banner, auth.uid())
S:1085     update public.ad_orders set status = 'approved', decided_by = auth.uid(), decided_at = now(),
S:1091   elsif p_decision = 'reject' then
S:1092     if coalesce(trim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:1093     if p_refund_method not in ('wallet', 'withdrawal') then return jsonb_build_object('ok', false, 'reason', 'bad_refund_method'); end if;
S:1094     update public.ad_orders set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reject_reason = trim(p_reason)
S:1096     if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 then
S:1099       if p_refund_method = 'withdrawal' then
S:1103         values (v_order.vendor_id, v_order.amount_piastres, coalesce(v_method, 'wallet'), coalesce(v_details, '{}'::jsonb), auth.uid(),
S:1108                 'Ad refund paid out (' || v_order.number || ')', auth.uid());
S:25575 REVOKE ALL ON FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text, p_refund_method text, p_banners jsonb) FROM PUBLIC;
S:25576 GRANT ALL ON FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text, p_refund_method text, p_banners jsonb) TO authenticated;
S:25577 GRANT ALL ON FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text, p_refund_method text, p_banners jsonb) TO service_role;
```

## public.fn_admin_decide_product — S:1134

```sql
S:1134 CREATE FUNCTION public.fn_admin_decide_product(p_product uuid, p_decision text, p_note text DEFAULT NULL::text, p_expected_submitted_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
S:1135     LANGUAGE plpgsql SECURITY DEFINER
S:1136     SET search_path TO 'public'
S:1137     AS $$
S:1144   if not (public.has_permission('products.review') or public.has_permission('products.review')) then
S:1145     raise exception 'not allowed: reviewer permission required' using errcode = '42501';
S:1147   if p_decision not in ('approve', 'approve_notes', 'reject', 'reject_final') then
S:1151   if v_product.id is null then
S:1154   if v_product.rejected_final then
S:1157   if p_decision = 'reject_final' then
S:1158     if v_product.status not in ('pending', 'rejected', 'approved') then
S:1161   elsif p_decision = 'reject' and v_product.status in ('pending', 'approved') then
S:1163   elsif v_product.status <> 'pending' then
S:1167   if p_expected_submitted_at is not null and v_product.submitted_at is distinct from p_expected_submitted_at then
S:1170   if p_decision in ('approve_notes', 'reject', 'reject_final') and coalesce(length(v_note), 0) < 3 then
S:1174   if p_decision like 'approve%' and exists (
S:1189     reviewed_by = auth.uid()
S:1200   values (auth.uid(), 'product.review', 'products', v_product.id::text,
S:25584 REVOKE ALL ON FUNCTION public.fn_admin_decide_product(p_product uuid, p_decision text, p_note text, p_expected_submitted_at timestamp with time zone) FROM PUBLIC;
S:25585 GRANT ALL ON FUNCTION public.fn_admin_decide_product(p_product uuid, p_decision text, p_note text, p_expected_submitted_at timestamp with time zone) TO authenticated;
S:25586 GRANT ALL ON FUNCTION public.fn_admin_decide_product(p_product uuid, p_decision text, p_note text, p_expected_submitted_at timestamp with time zone) TO service_role;
```

## public.fn_admin_decide_refund — S:1212

```sql
S:1212 CREATE FUNCTION public.fn_admin_decide_refund(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL::text, p_options jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:1213     LANGUAGE plpgsql SECURITY DEFINER
S:1214     SET search_path TO 'public'
S:1215     AS $$
S:1218   if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1220   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1221   if v_req.status <> 'pending_admin' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
S:1222   if v_req.resolution <> 'refund' and coalesce(p_options->>'resolution', '') = 'refund' then
S:1227   if coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'approved' then
S:1229     if not coalesce((v_ex->>'skipped')::boolean, false) then
S:25593 REVOKE ALL ON FUNCTION public.fn_admin_decide_refund(p_request_id uuid, p_items jsonb, p_note text, p_options jsonb) FROM PUBLIC;
S:25594 GRANT ALL ON FUNCTION public.fn_admin_decide_refund(p_request_id uuid, p_items jsonb, p_note text, p_options jsonb) TO authenticated;
S:25595 GRANT ALL ON FUNCTION public.fn_admin_decide_refund(p_request_id uuid, p_items jsonb, p_note text, p_options jsonb) TO service_role;
```

## public.fn_admin_decide_store_change — S:1243

```sql
S:1243 CREATE FUNCTION public.fn_admin_decide_store_change(p_request uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:1244     LANGUAGE plpgsql SECURITY DEFINER
S:1245     SET search_path TO 'public'
S:1246     AS $_$
S:1253   if not (public.has_permission('store_changes.review') or public.has_permission('vendors.review')) then
S:1254     raise exception 'not allowed' using errcode = '42501';
S:1256   if p_decision not in ('approve', 'reject') then return jsonb_build_object('ok', false, 'reason', 'bad_decision'); end if;
S:1258   if v_req.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1259   if v_req.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
S:1260   if p_decision = 'reject' and length(btrim(coalesce(p_reason, ''))) < 3 then
S:1264   if p_decision = 'approve' then
S:1267       if v_req.changes ? f then
S:1276     reviewed_by = auth.uid(), reviewed_at = now()
S:1283   values (auth.uid(), 'vendor.change_' || p_decision, 'vendors', v_req.vendor_id::text, v_req.previous,
S:25602 REVOKE ALL ON FUNCTION public.fn_admin_decide_store_change(p_request uuid, p_decision text, p_reason text) FROM PUBLIC;
S:25603 GRANT ALL ON FUNCTION public.fn_admin_decide_store_change(p_request uuid, p_decision text, p_reason text) TO authenticated;
S:25604 GRANT ALL ON FUNCTION public.fn_admin_decide_store_change(p_request uuid, p_decision text, p_reason text) TO service_role;
```

## public.fn_admin_delete_packaging_item — S:1293

```sql
S:1293 CREATE FUNCTION public.fn_admin_delete_packaging_item(p_item_id uuid) RETURNS jsonb
S:1294     LANGUAGE plpgsql SECURITY DEFINER
S:1295     SET search_path TO 'public'
S:1296     AS $$
S:1299   if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1301   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1302   if exists (select 1 from public.packaging_order_items where item_id = p_item_id) then
S:25611 REVOKE ALL ON FUNCTION public.fn_admin_delete_packaging_item(p_item_id uuid) FROM PUBLIC;
S:25612 GRANT ALL ON FUNCTION public.fn_admin_delete_packaging_item(p_item_id uuid) TO authenticated;
S:25613 GRANT ALL ON FUNCTION public.fn_admin_delete_packaging_item(p_item_id uuid) TO service_role;
```

## public.fn_admin_delete_products — S:1317

```sql
S:1317 CREATE FUNCTION public.fn_admin_delete_products(p_ids uuid[], p_reason text, p_mode text DEFAULT 'delete'::text) RETURNS jsonb
S:1318     LANGUAGE plpgsql SECURITY DEFINER
S:1319     SET search_path TO 'public'
S:1320     AS $$
S:1328   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1329   if p_mode not in ('delete', 'archive') then return jsonb_build_object('ok', false, 'reason', 'bad_mode'); end if;
S:1330   if coalesce(length(trim(p_reason)), 0) < 3 then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:1331   if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 200 then
S:1339     if p_mode = 'delete' and not exists (select 1 from public.order_items oi where oi.product_id = v_id) then
S:1346       if (v_before->>'deleted_at') is null then
S:1353       if p_mode = 'delete' then v_sold_archived := v_sold_archived + 1; end if;
S:25620 REVOKE ALL ON FUNCTION public.fn_admin_delete_products(p_ids uuid[], p_reason text, p_mode text) FROM PUBLIC;
S:25621 GRANT ALL ON FUNCTION public.fn_admin_delete_products(p_ids uuid[], p_reason text, p_mode text) TO authenticated;
S:25622 GRANT ALL ON FUNCTION public.fn_admin_delete_products(p_ids uuid[], p_reason text, p_mode text) TO service_role;
```

## public.fn_admin_delete_role — S:1365

```sql
S:1365 CREATE FUNCTION public.fn_admin_delete_role(p_slug text) RETURNS jsonb
S:1366     LANGUAGE plpgsql SECURITY DEFINER
S:1367     SET search_path TO 'public'
S:1368     AS $$
S:1370   if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1371   if p_slug in ('admin', 'staff', 'vendor', 'customer') or exists (select 1 from public.roles where slug = p_slug and is_system) then
S:25629 GRANT ALL ON FUNCTION public.fn_admin_delete_role(p_slug text) TO anon;
S:25630 GRANT ALL ON FUNCTION public.fn_admin_delete_role(p_slug text) TO authenticated;
S:25631 GRANT ALL ON FUNCTION public.fn_admin_delete_role(p_slug text) TO service_role;
```

## public.fn_admin_delete_user — S:1385

```sql
S:1385 CREATE FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:1386     LANGUAGE plpgsql SECURITY DEFINER
S:1387     SET search_path TO 'public'
S:1388     AS $$
S:1391   if not (public.is_admin() or public.has_permission('users.delete')) then
S:1392     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:1394   if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
S:1396   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1397   if v_role = 'admin' then return jsonb_build_object('ok', false, 'reason', 'higher_rank'); end if; -- admin accounts are out of reach
S:1398   if v_role in ('admin', 'staff') and not public.is_admin() then
S:1399     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:1401   if v_role = 'admin' and (select count(*) from public.profiles where role = 'admin' and id <> p_user) = 0 then
S:1404   if exists (select 1 from public.orders where user_id = p_user) then
S:1408   if v_vendor is not null then
S:1409     if exists (select 1 from public.order_items where vendor_id = v_vendor)
S:1416     if coalesce(v_wallet, 0) <> 0 then
S:1433   if exists (select 1 from public.withdrawal_requests w where w.requested_by = p_user
S:25638 REVOKE ALL ON FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text) FROM PUBLIC;
S:25639 GRANT ALL ON FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text) TO authenticated;
S:25640 GRANT ALL ON FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text) TO service_role;
```

## public.fn_admin_edit_email_template — S:1452

```sql
S:1452 CREATE FUNCTION public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb DEFAULT NULL::jsonb, p_restore_version integer DEFAULT NULL::integer, p_html_ar text DEFAULT NULL::text, p_html_en text DEFAULT NULL::text) RETURNS jsonb
S:1453     LANGUAGE plpgsql SECURITY DEFINER
S:1454     SET search_path TO 'public'
S:1455     AS $$
S:1458   if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
S:1460   if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
S:1461   if t.revision<>p_revision then return jsonb_build_object('ok',false,'reason','conflict'); end if;
S:1462   if p_intent not in ('draft','publish','restore') then return jsonb_build_object('ok',false,'reason','bad_intent'); end if;
S:1463   if p_intent='restore' then
S:1467   if c is null or not public.email_content_valid(c,t.variables) then
S:1470   if p_key like 'auth:%' then
S:1471     if p_key='auth:invite' then
S:1472       if c->'ar'->>'buttonUrl' !~ '\{\{\s*confirmation_url\s*\}\}' or c->'en'->>'buttonUrl' !~ '\{\{\s*confirmation_url\s*\}\}' then
S:1475     elsif ((c->'ar'->>'body') || (c->'ar'->>'code')) !~ '\{\{\s*code\s*\}\}' or ((c->'en'->>'body') || (c->'en'->>'code')) !~ '\{\{\s*code\s*\}\}' then
S:1479   if p_intent='draft' then
S:1486       updated_at=now(),updated_by=auth.uid() where key=p_key returning * into updated;
S:1488       values(p_key,updated.version,to_jsonb(updated),auth.uid());
S:25647 REVOKE ALL ON FUNCTION public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb, p_restore_version integer, p_html_ar text, p_html_en text) FROM PUBLIC;
S:25648 GRANT ALL ON FUNCTION public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb, p_restore_version integer, p_html_ar text, p_html_en text) TO authenticated;
S:25649 GRANT ALL ON FUNCTION public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb, p_restore_version integer, p_html_ar text, p_html_en text) TO service_role;
```

## public.fn_admin_email_provider_state — S:1500

```sql
S:1500 CREATE FUNCTION public.fn_admin_email_provider_state() RETURNS jsonb
S:1501     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1502     SET search_path TO 'public'
S:1503     AS $$
S:1505   if not public.is_admin() then
S:1506     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:25656 REVOKE ALL ON FUNCTION public.fn_admin_email_provider_state() FROM PUBLIC;
S:25657 GRANT ALL ON FUNCTION public.fn_admin_email_provider_state() TO authenticated;
S:25658 GRANT ALL ON FUNCTION public.fn_admin_email_provider_state() TO service_role;
```

## public.fn_admin_email_templates — S:1519

```sql
S:1519 CREATE FUNCTION public.fn_admin_email_templates() RETURNS jsonb
S:1520     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1521     SET search_path TO 'public'
S:1522     AS $$
S:1524   if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
S:25665 REVOKE ALL ON FUNCTION public.fn_admin_email_templates() FROM PUBLIC;
S:25666 GRANT ALL ON FUNCTION public.fn_admin_email_templates() TO authenticated;
S:25667 GRANT ALL ON FUNCTION public.fn_admin_email_templates() TO service_role;
```

## public.fn_admin_evaluate_achievements — S:1539

```sql
S:1539 CREATE FUNCTION public.fn_admin_evaluate_achievements() RETURNS jsonb
S:1540     LANGUAGE plpgsql SECURITY DEFINER
S:1541     SET search_path TO 'public'
S:1542     AS $$
S:1544   if not public.has_permission('badges.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:25674 REVOKE ALL ON FUNCTION public.fn_admin_evaluate_achievements() FROM PUBLIC;
S:25675 GRANT ALL ON FUNCTION public.fn_admin_evaluate_achievements() TO authenticated;
S:25676 GRANT ALL ON FUNCTION public.fn_admin_evaluate_achievements() TO service_role;
```

## public.fn_admin_execute_refund — S:1554

```sql
S:1554 CREATE FUNCTION public.fn_admin_execute_refund(p_request_id uuid, p_note text DEFAULT NULL::text, p_method text DEFAULT 'original'::text, p_reference text DEFAULT NULL::text) RETURNS jsonb
S:1555     LANGUAGE plpgsql SECURITY DEFINER
S:1556     SET search_path TO 'public'
S:1557     AS $$
S:1565   if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1567   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1568   if v_req.status = 'refunded' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
S:1569   if v_req.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'not_approved'); end if;
S:1570   if v_req.logistics_status = 'awaiting_return' then
S:1576   if v_req.resolution <> 'refund' and v_due <= 0 then
S:1580   if coalesce(p_method, '') not in ('original', 'bank_transfer', 'wallet', 'cash', 'other', 'store_wallet') then
S:1583   update public.refund_requests set status = 'refunded', executed_at = now(), executed_by = auth.uid(),
S:1588   if p_method = 'store_wallet' and v_due > 0 then
S:1595     if not coalesce((v_wallet_res->>'ok')::boolean, false) then
S:1596       raise exception 'wallet_failed:%', coalesce(v_wallet_res->>'reason', 'unknown');
S:1612   values (v_order.id, v_order.status, 'refund_executed', auth.uid());
S:25683 REVOKE ALL ON FUNCTION public.fn_admin_execute_refund(p_request_id uuid, p_note text, p_method text, p_reference text) FROM PUBLIC;
S:25684 GRANT ALL ON FUNCTION public.fn_admin_execute_refund(p_request_id uuid, p_note text, p_method text, p_reference text) TO authenticated;
S:25685 GRANT ALL ON FUNCTION public.fn_admin_execute_refund(p_request_id uuid, p_note text, p_method text, p_reference text) TO service_role;
```

## public.fn_admin_finalize_new_user — S:1631

```sql
S:1631 CREATE FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[] DEFAULT '{}'::text[], p_revokes text[] DEFAULT '{}'::text[]) RETURNS jsonb
S:1632     LANGUAGE plpgsql SECURITY DEFINER
S:1633     SET search_path TO 'public'
S:1634     AS $_$
S:1638   if v_base is null then return jsonb_build_object('ok', false, 'reason', 'bad_role'); end if;
S:1639   if v_base in ('admin', 'staff') and not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1640   if v_base = 'vendor' and not (public.has_permission('users.create') or public.has_permission('vendors.create')) then
S:1641     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:1643   if v_base = 'customer' and not public.has_permission('users.create') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1644   if not exists (select 1 from public.profiles where id = p_user) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1655   if v_base = 'staff' and (cardinality(coalesce(p_grants, '{}')) > 0 or cardinality(coalesce(p_revokes, '{}')) > 0) then
S:1663   if v_doc.id is not null then
S:25692 REVOKE ALL ON FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[], p_revokes text[]) FROM PUBLIC;
S:25693 GRANT ALL ON FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[], p_revokes text[]) TO authenticated;
S:25694 GRANT ALL ON FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[], p_revokes text[]) TO service_role;
```

## public.fn_admin_grant_ad — S:1679

```sql
S:1679 CREATE FUNCTION public.fn_admin_grant_ad(p_vendor_id uuid, p_package_id uuid, p_days integer DEFAULT NULL::integer) RETURNS jsonb
S:1680     LANGUAGE plpgsql SECURITY DEFINER
S:1681     SET search_path TO 'public'
S:1682     AS $$
S:1685   if not public.has_permission('ads.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1687   if not found or not v_pkg.is_active then
S:1691   if v_days is null or v_days <= 0 then return jsonb_build_object('ok', false, 'reason', 'bad_days'); end if;
S:1699           'admin_grant', 'active', now(), now() + make_interval(days => v_days), auth.uid())
S:25701 REVOKE ALL ON FUNCTION public.fn_admin_grant_ad(p_vendor_id uuid, p_package_id uuid, p_days integer) FROM PUBLIC;
S:25702 GRANT ALL ON FUNCTION public.fn_admin_grant_ad(p_vendor_id uuid, p_package_id uuid, p_days integer) TO authenticated;
S:25703 GRANT ALL ON FUNCTION public.fn_admin_grant_ad(p_vendor_id uuid, p_package_id uuid, p_days integer) TO service_role;
```

## public.fn_admin_hide_product — S:1712

```sql
S:1712 CREATE FUNCTION public.fn_admin_hide_product(p_product_id uuid, p_hide boolean, p_reason text) RETURNS jsonb
S:1713     LANGUAGE plpgsql SECURITY DEFINER
S:1714     SET search_path TO 'public'
S:1715     AS $$
S:1718   if not public.has_permission('products.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1719   if p_hide and (p_reason is null or length(trim(p_reason)) < 3) then
S:1723   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:25710 REVOKE ALL ON FUNCTION public.fn_admin_hide_product(p_product_id uuid, p_hide boolean, p_reason text) FROM PUBLIC;
S:25711 GRANT ALL ON FUNCTION public.fn_admin_hide_product(p_product_id uuid, p_hide boolean, p_reason text) TO authenticated;
S:25712 GRANT ALL ON FUNCTION public.fn_admin_hide_product(p_product_id uuid, p_hide boolean, p_reason text) TO service_role;
```

## public.fn_admin_import_areas — S:1736

```sql
S:1736 CREATE FUNCTION public.fn_admin_import_areas(p_rows jsonb) RETURNS jsonb
S:1737     LANGUAGE plpgsql SECURITY DEFINER
S:1738     SET search_path TO 'public'
S:1739     AS $$
S:1743   if not public.has_permission('zones.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1751     if v_gid is null or not exists (select 1 from public.governorates g where g.id = v_gid) then
S:1754     if coalesce(trim(coalesce(r->>'name_ar','')), '') = '' then
S:1757     if coalesce(r->>'pickup_fee_piastres', '')::text <> '' then
S:1759       if v_pickup is null or v_pickup < 0 then
S:1764     if exists (select 1 from public.areas a
S:25719 REVOKE ALL ON FUNCTION public.fn_admin_import_areas(p_rows jsonb) FROM PUBLIC;
S:25720 GRANT ALL ON FUNCTION public.fn_admin_import_areas(p_rows jsonb) TO authenticated;
S:25721 GRANT ALL ON FUNCTION public.fn_admin_import_areas(p_rows jsonb) TO service_role;
```

## public.fn_admin_leaf_page — S:1790

```sql
S:1790 CREATE FUNCTION public.fn_admin_leaf_page(p_q text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0) RETURNS TABLE(id uuid, name_ar text, name_en text, parent_ar text, parent_en text, attr_count integer, total bigint)
S:1791     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1792     SET search_path TO 'public'
S:1793     AS $$
S:1797   if not public.has_catalog('attributes') then
S:1798     raise exception 'forbidden_admin_only' using errcode = '42501';
S:25728 REVOKE ALL ON FUNCTION public.fn_admin_leaf_page(p_q text, p_limit integer, p_offset integer) FROM PUBLIC;
S:25729 GRANT ALL ON FUNCTION public.fn_admin_leaf_page(p_q text, p_limit integer, p_offset integer) TO authenticated;
S:25730 GRANT ALL ON FUNCTION public.fn_admin_leaf_page(p_q text, p_limit integer, p_offset integer) TO service_role;
```

## public.fn_admin_log_product_edit — S:1839

```sql
S:1839 CREATE FUNCTION public.fn_admin_log_product_edit(p_product_id uuid, p_reason text) RETURNS jsonb
S:1840     LANGUAGE plpgsql SECURITY DEFINER
S:1841     SET search_path TO 'public'
S:1842     AS $$
S:1848   if not public.has_permission('products.edit') then
S:1849     raise exception 'not allowed: products.edit permission required' using errcode = '42501';
S:1851   if v_reason is null or length(v_reason) < 5 then
S:1855   if v_product.id is null then
S:1860   values (auth.uid(), 'product.admin_edit', 'products', v_product.id::text,
S:1864   if v_owner is not null then
S:25737 REVOKE ALL ON FUNCTION public.fn_admin_log_product_edit(p_product_id uuid, p_reason text) FROM PUBLIC;
S:25738 GRANT ALL ON FUNCTION public.fn_admin_log_product_edit(p_product_id uuid, p_reason text) TO authenticated;
S:25739 GRANT ALL ON FUNCTION public.fn_admin_log_product_edit(p_product_id uuid, p_reason text) TO service_role;
```

## public.fn_admin_log_test_email — S:1878

```sql
S:1878 CREATE FUNCTION public.fn_admin_log_test_email(p_template text, p_to text, p_status text, p_error text DEFAULT NULL::text) RETURNS jsonb
S:1879     LANGUAGE plpgsql SECURITY DEFINER
S:1880     SET search_path TO 'public'
S:1881     AS $$
S:1883   if not public.is_admin() then
S:1884     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:1886   if p_status not in ('sent', 'failed', 'not_configured') then
S:25746 REVOKE ALL ON FUNCTION public.fn_admin_log_test_email(p_template text, p_to text, p_status text, p_error text) FROM PUBLIC;
S:25747 GRANT ALL ON FUNCTION public.fn_admin_log_test_email(p_template text, p_to text, p_status text, p_error text) TO authenticated;
S:25748 GRANT ALL ON FUNCTION public.fn_admin_log_test_email(p_template text, p_to text, p_status text, p_error text) TO service_role;
```

## public.fn_admin_messaging_secrets — S:1901

```sql
S:1901 CREATE FUNCTION public.fn_admin_messaging_secrets() RETURNS jsonb
S:1902     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1903     SET search_path TO 'public'
S:1904     AS $$
S:1906   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:25755 REVOKE ALL ON FUNCTION public.fn_admin_messaging_secrets() FROM PUBLIC;
S:25756 GRANT ALL ON FUNCTION public.fn_admin_messaging_secrets() TO authenticated;
S:25757 GRANT ALL ON FUNCTION public.fn_admin_messaging_secrets() TO service_role;
```

## public.fn_admin_nav_counts — S:1917

```sql
S:1917 CREATE FUNCTION public.fn_admin_nav_counts() RETURNS jsonb
S:1918     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1919     SET search_path TO 'public'
S:1920     AS $$
S:1923   if public.has_permission('orders.view') then
S:1926   if public.has_permission('refunds.view') then
S:1929   if public.has_permission('shipping.manage') then
S:1932   if public.has_permission('packaging.view') then
S:1935   if public.has_permission('vendors.view') then
S:1938   if public.has_permission('store_changes.review') then
S:1941   if public.has_permission('withdrawals.view') then
S:1944   if public.has_permission('products.view') then
S:1947   if public.has_permission('reviews.moderate') then
S:1950   if public.has_permission('services.manage') then
S:25764 REVOKE ALL ON FUNCTION public.fn_admin_nav_counts() FROM PUBLIC;
S:25765 GRANT ALL ON FUNCTION public.fn_admin_nav_counts() TO authenticated;
S:25766 GRANT ALL ON FUNCTION public.fn_admin_nav_counts() TO service_role;
```

## public.fn_admin_order_refundables — S:1961

```sql
S:1961 CREATE FUNCTION public.fn_admin_order_refundables(p_order_id uuid) RETURNS jsonb
S:1962     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:1963     SET search_path TO 'public'
S:1964     AS $$
S:1966   if not public.has_permission('refunds.view') then return null; end if;
S:25773 REVOKE ALL ON FUNCTION public.fn_admin_order_refundables(p_order_id uuid) FROM PUBLIC;
S:25774 GRANT ALL ON FUNCTION public.fn_admin_order_refundables(p_order_id uuid) TO authenticated;
S:25775 GRANT ALL ON FUNCTION public.fn_admin_order_refundables(p_order_id uuid) TO service_role;
```

## public.fn_admin_packaging_order_action — S:1982

```sql
S:1982 CREATE FUNCTION public.fn_admin_packaging_order_action(p_order_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:1983     LANGUAGE plpgsql SECURITY DEFINER
S:1984     SET search_path TO 'public'
S:1985     AS $$
S:1993   if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:1995   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:1997   if p_action = 'process' then
S:1998     if v_order.status <> 'confirmed' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2000   elsif p_action = 'ship' then
S:2001     if v_order.status not in ('confirmed', 'processing') then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2006   elsif p_action = 'deliver' then
S:2007     if v_order.status <> 'shipped' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2010     if v_order.payment_method = 'cod' and v_order.payment_status = 'cod_pending' then
S:2012       values (p_order_id, 'cod', 'cod', 'cod', 'cod:' || p_order_id::text, v_order.total_piastres, 'succeeded', auth.uid())
S:2016   elsif p_action = 'cancel' then
S:2017     if v_order.status in ('delivered', 'cancelled') then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2018     if coalesce(trim(p_payload->>'reason'), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:2019     if v_method not in ('wallet', 'original') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
S:2031     if v_bal.id is not null and v_refund > 0 then
S:2037     if v_refund > 0 then
S:25782 REVOKE ALL ON FUNCTION public.fn_admin_packaging_order_action(p_order_id uuid, p_action text, p_payload jsonb) FROM PUBLIC;
S:25783 GRANT ALL ON FUNCTION public.fn_admin_packaging_order_action(p_order_id uuid, p_action text, p_payload jsonb) TO authenticated;
S:25784 GRANT ALL ON FUNCTION public.fn_admin_packaging_order_action(p_order_id uuid, p_action text, p_payload jsonb) TO service_role;
```

## public.fn_admin_packaging_record_payment — S:2063

```sql
S:2063 CREATE FUNCTION public.fn_admin_packaging_record_payment(p_order_id uuid, p_amount integer, p_reference text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:2064     LANGUAGE plpgsql SECURITY DEFINER
S:2065     SET search_path TO 'public'
S:2066     AS $$
S:2069   if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2070   if coalesce(trim(p_reference), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reference_required'); end if;
S:2072   if v_number is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:25791 REVOKE ALL ON FUNCTION public.fn_admin_packaging_record_payment(p_order_id uuid, p_amount integer, p_reference text, p_note text) FROM PUBLIC;
S:25792 GRANT ALL ON FUNCTION public.fn_admin_packaging_record_payment(p_order_id uuid, p_amount integer, p_reference text, p_note text) TO authenticated;
S:25793 GRANT ALL ON FUNCTION public.fn_admin_packaging_record_payment(p_order_id uuid, p_amount integer, p_reference text, p_note text) TO service_role;
```

## public.fn_admin_packaging_return_action — S:2082

```sql
S:2082 CREATE FUNCTION public.fn_admin_packaging_return_action(p_return_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:2083     LANGUAGE plpgsql SECURITY DEFINER
S:2084     SET search_path TO 'public'
S:2085     AS $$
S:2094   if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2096   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2102   if p_action = 'approve' then
S:2103     if v_ret.status <> 'requested' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2109   elsif p_action = 'reject' then
S:2110     if v_ret.status <> 'requested' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2111     if coalesce(trim(p_payload->>'note'), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:2113   elsif p_action = 'receive' then
S:2114     if v_ret.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2115     if not v_ret.restocked then
S:2123   elsif p_action = 'refund' then
S:2124     if v_ret.status <> 'received' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
S:2125     if v_method not in ('wallet', 'original') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
S:2128     if v_bal.id is not null then
S:2136     if v_cash > 0 then
S:25800 REVOKE ALL ON FUNCTION public.fn_admin_packaging_return_action(p_return_id uuid, p_action text, p_payload jsonb) FROM PUBLIC;
S:25801 GRANT ALL ON FUNCTION public.fn_admin_packaging_return_action(p_return_id uuid, p_action text, p_payload jsonb) TO authenticated;
S:25802 GRANT ALL ON FUNCTION public.fn_admin_packaging_return_action(p_return_id uuid, p_action text, p_payload jsonb) TO service_role;
```

## public.fn_admin_product_commission — S:2165

```sql
S:2165 CREATE FUNCTION public.fn_admin_product_commission(p_product uuid) RETURNS jsonb
S:2166     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:2167     SET search_path TO 'public'
S:2168     AS $$
S:2171   if not (public.is_admin() or exists (select 1 from public.profiles where id = auth.uid() and role = 'staff' and status <> 'blocked')) then
S:2172     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:2175   if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:25809 REVOKE ALL ON FUNCTION public.fn_admin_product_commission(p_product uuid) FROM PUBLIC;
S:25810 GRANT ALL ON FUNCTION public.fn_admin_product_commission(p_product uuid) TO authenticated;
S:25811 GRANT ALL ON FUNCTION public.fn_admin_product_commission(p_product uuid) TO service_role;
```

## public.fn_admin_publish_batch — S:2184

```sql
S:2184 CREATE FUNCTION public.fn_admin_publish_batch(p_batch uuid) RETURNS jsonb
S:2185     LANGUAGE plpgsql SECURITY DEFINER
S:2186     SET search_path TO 'public'
S:2187     AS $$
S:2193   if not public.is_admin() then
S:2194     raise exception 'forbidden_admin_only' using errcode = '42501';
S:2197   if not found then raise exception 'batch_not_found'; end if;
S:2198   if v_batch.status <> 'staged' then
S:2199     raise exception 'batch_not_staged: status=%', v_batch.status;
S:2201   if v_batch.dry_run then
S:2202     raise exception 'batch_is_dry_run: re-import without --dry-run first';
S:2208   if v_pending > 0 then
S:2211     raise exception 'publish_gate_blocked: % template(s) pending review (first: %)', v_pending, v_first_pending;
S:2215   if v_rejected > 0 then
S:2216     raise exception 'publish_gate_blocked: % template(s) rejected', v_rejected;
S:2220   if v_zero > 0 then
S:2221     raise exception 'publish_gate_blocked: % zero-field template(s)', v_zero;
S:2226   values (auth.uid(), 'admin.batch.publish_attempted', 'import_batches', p_batch::text,
S:2228   raise exception 'publish_deferred_D16: production target not provided by owner';
S:25818 REVOKE ALL ON FUNCTION public.fn_admin_publish_batch(p_batch uuid) FROM PUBLIC;
S:25819 GRANT ALL ON FUNCTION public.fn_admin_publish_batch(p_batch uuid) TO authenticated;
S:25820 GRANT ALL ON FUNCTION public.fn_admin_publish_batch(p_batch uuid) TO service_role;
```

## public.fn_admin_publish_legal — S:2236

```sql
S:2236 CREATE FUNCTION public.fn_admin_publish_legal(p_kind text, p_version text, p_title_ar text, p_title_en text, p_body jsonb, p_notes text DEFAULT NULL::text, p_source_file text DEFAULT NULL::text) RETURNS jsonb
S:2237     LANGUAGE plpgsql SECURITY DEFINER
S:2238     SET search_path TO 'public'
S:2239     AS $_$
S:2242   if not public.has_permission('legal.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2243   if p_kind not in ('terms', 'seller_agreement') then return jsonb_build_object('ok', false, 'reason', 'bad_kind'); end if;
S:2244   if coalesce(p_version, '') !~ '^[0-9A-Za-z.\-]{1,20}$' then return jsonb_build_object('ok', false, 'reason', 'bad_version'); end if;
S:2245   if exists (select 1 from public.legal_documents where kind = p_kind and version = p_version) then
S:2248   if jsonb_typeof(p_body -> 'sections') <> 'array' or jsonb_array_length(p_body -> 'sections') = 0 then
S:2251   if coalesce(trim(p_title_ar), '') = '' or coalesce(trim(p_title_en), '') = '' then
S:2258           true, nullif(trim(coalesce(p_source_file, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
S:25827 REVOKE ALL ON FUNCTION public.fn_admin_publish_legal(p_kind text, p_version text, p_title_ar text, p_title_en text, p_body jsonb, p_notes text, p_source_file text) FROM PUBLIC;
S:25828 GRANT ALL ON FUNCTION public.fn_admin_publish_legal(p_kind text, p_version text, p_title_ar text, p_title_en text, p_body jsonb, p_notes text, p_source_file text) TO authenticated;
S:25829 GRANT ALL ON FUNCTION public.fn_admin_publish_legal(p_kind text, p_version text, p_title_ar text, p_title_en text, p_body jsonb, p_notes text, p_source_file text) TO service_role;
```

## public.fn_admin_reinstate_vendor — S:2270

```sql
S:2270 CREATE FUNCTION public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text DEFAULT NULL::text) RETURNS jsonb
S:2271     LANGUAGE plpgsql SECURITY DEFINER
S:2272     SET search_path TO 'public'
S:2273     AS $$
S:2276   if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2281     reviewed_by = auth.uid(), reviewed_at = now()
S:2283   if not found then return jsonb_build_object('ok', false, 'reason', 'not_suspended'); end if;
S:25836 REVOKE ALL ON FUNCTION public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text) FROM PUBLIC;
S:25837 GRANT ALL ON FUNCTION public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text) TO authenticated;
S:25838 GRANT ALL ON FUNCTION public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text) TO service_role;
```

## public.fn_admin_reject_brand — S:2298

```sql
S:2298 CREATE FUNCTION public.fn_admin_reject_brand(p_brand uuid, p_replacement uuid, p_note text) RETURNS jsonb
S:2299     LANGUAGE plpgsql SECURITY DEFINER
S:2300     SET search_path TO 'public'
S:2301     AS $$
S:2309   if not (public.has_catalog('brands') or public.has_permission('products.review')) then
S:2310     raise exception 'not allowed: catalog permission required' using errcode = '42501';
S:2314   if v_brand.id is null then
S:2317   if v_brand.review_status <> 'pending' then
S:2321   if p_replacement is not null then
S:2325     if v_rep.id is null then
S:2339   if p_replacement is not null then
S:2360   values (auth.uid(), 'brand.rejected', 'brands', v_brand.id::text,
S:2364   if v_brand.proposed_by is not null then
S:25845 REVOKE ALL ON FUNCTION public.fn_admin_reject_brand(p_brand uuid, p_replacement uuid, p_note text) FROM PUBLIC;
S:25846 GRANT ALL ON FUNCTION public.fn_admin_reject_brand(p_brand uuid, p_replacement uuid, p_note text) TO authenticated;
S:25847 GRANT ALL ON FUNCTION public.fn_admin_reject_brand(p_brand uuid, p_replacement uuid, p_note text) TO service_role;
```

## public.fn_admin_return_received — S:2379

```sql
S:2379 CREATE FUNCTION public.fn_admin_return_received(p_request_id uuid, p_note text DEFAULT NULL::text) RETURNS jsonb
S:2380     LANGUAGE plpgsql SECURITY DEFINER
S:2381     SET search_path TO 'public'
S:2382     AS $$
S:2385   if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2387   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2388   if v_req.status not in ('approved', 'refunded') then return jsonb_build_object('ok', false, 'reason', 'not_approved'); end if;
S:2389   if v_req.logistics_status = 'received' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
S:25854 REVOKE ALL ON FUNCTION public.fn_admin_return_received(p_request_id uuid, p_note text) FROM PUBLIC;
S:25855 GRANT ALL ON FUNCTION public.fn_admin_return_received(p_request_id uuid, p_note text) TO authenticated;
S:25856 GRANT ALL ON FUNCTION public.fn_admin_return_received(p_request_id uuid, p_note text) TO service_role;
```

## public.fn_admin_review_document — S:2400

```sql
S:2400 CREATE FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:2401     LANGUAGE plpgsql SECURITY DEFINER
S:2402     SET search_path TO 'public'
S:2403     AS $$
S:2406   if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2407   if p_decision not in ('verified', 'rejected', 'pending') then return jsonb_build_object('ok', false, 'reason', 'bad_decision'); end if;
S:2408   if p_decision = 'rejected' and coalesce(p_reason, '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:2413     reviewed_by = auth.uid(), reviewed_at = now()
S:2415   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2417   if p_decision = 'rejected' then
S:25863 REVOKE ALL ON FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text, p_note text) FROM PUBLIC;
S:25864 GRANT ALL ON FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text, p_note text) TO authenticated;
S:25865 GRANT ALL ON FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text, p_note text) TO service_role;
```

## public.fn_admin_review_product — S:2434

```sql
S:2434 CREATE FUNCTION public.fn_admin_review_product(p_product_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:2435     LANGUAGE plpgsql SECURITY DEFINER
S:2436     SET search_path TO 'public'
S:2437     AS $$
S:2442   if not (public.has_permission('products.review') or public.has_permission('products.review')) then
S:2443     raise exception 'not allowed: reviewer permission required' using errcode = '42501';
S:2445   if p_decision not in ('approve', 'reject') then
S:2446     raise exception 'invalid decision';
S:2449   if v_product.id is null then
S:2450     raise exception 'product not found';
S:2452   if v_product.status <> 'pending' then
S:2453     raise exception 'product is not awaiting review (status %)', v_product.status;
S:2455   if p_decision = 'reject' and coalesce(trim(p_reason), '') = '' then
S:2456     raise exception 'a rejection reason is mandatory';
S:2476   values (auth.uid(), 'product.review', 'products', v_product.id::text,
S:25872 REVOKE ALL ON FUNCTION public.fn_admin_review_product(p_product_id uuid, p_decision text, p_reason text) FROM PUBLIC;
S:25873 GRANT ALL ON FUNCTION public.fn_admin_review_product(p_product_id uuid, p_decision text, p_reason text) TO authenticated;
S:25874 GRANT ALL ON FUNCTION public.fn_admin_review_product(p_product_id uuid, p_decision text, p_reason text) TO service_role;
```

## public.fn_admin_review_template — S:2488

```sql
S:2488 CREATE FUNCTION public.fn_admin_review_template(p_template uuid, p_action text, p_fields text[] DEFAULT NULL::text[], p_axes text[] DEFAULT NULL::text[], p_note text DEFAULT ''::text) RETURNS jsonb
S:2489     LANGUAGE plpgsql SECURITY DEFINER
S:2490     SET search_path TO 'public'
S:2491     AS $$
S:2496   if not public.has_catalog('attributes') then
S:2497     raise exception 'forbidden_admin_only' using errcode = '42501';
S:2499   if p_action not in ('approve','adjust','reject') then
S:2500     raise exception 'bad_action';
S:2503   if not found then raise exception 'template_not_found'; end if;
S:2504   if v_row.review_status = 'rejected' and p_action <> 'adjust' then
S:2505     raise exception 'template_already_rejected';
S:2517     reviewed_by = auth.uid(),
S:2522   values (auth.uid(), 'admin.template.review', 'staging_templates', p_template::text,
S:25881 REVOKE ALL ON FUNCTION public.fn_admin_review_template(p_template uuid, p_action text, p_fields text[], p_axes text[], p_note text) FROM PUBLIC;
S:25882 GRANT ALL ON FUNCTION public.fn_admin_review_template(p_template uuid, p_action text, p_fields text[], p_axes text[], p_note text) TO authenticated;
S:25883 GRANT ALL ON FUNCTION public.fn_admin_review_template(p_template uuid, p_action text, p_fields text[], p_axes text[], p_note text) TO service_role;
```

## public.fn_admin_review_vendor — S:2533

```sql
S:2533 CREATE FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:2534     LANGUAGE plpgsql SECURITY DEFINER
S:2535     SET search_path TO 'public'
S:2536     AS $$
S:2542   if not (public.has_permission('vendors.review') or public.has_permission('vendors.review')) then
S:2543     raise exception 'not allowed: reviewer permission required' using errcode = '42501';
S:2545   if p_decision not in ('approve', 'reject') then
S:2546     raise exception 'invalid decision';
S:2549   if v_vendor.id is null then
S:2550     raise exception 'vendor not found';
S:2552   if v_vendor.status <> 'pending' then
S:2553     raise exception 'vendor is not awaiting review (status %)', v_vendor.status;
S:2555   if p_decision = 'reject' and coalesce(trim(p_reason), '') = '' then
S:2556     raise exception 'a rejection reason is mandatory';
S:2559   if p_decision = 'approve' and not exists (
S:2562     raise exception 'seller_agreement_not_accepted';
S:2568     reviewed_by = auth.uid(),
S:2570     -- activation starts the grace clock if still unverified
S:2589   values (auth.uid(), 'vendor.review', 'vendors', v_vendor.id::text,
S:25890 REVOKE ALL ON FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text) FROM PUBLIC;
S:25891 GRANT ALL ON FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text) TO authenticated;
S:25892 GRANT ALL ON FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text) TO service_role;
```

## public.fn_admin_save_achievement — S:2601

```sql
S:2601 CREATE FUNCTION public.fn_admin_save_achievement(p_kind text, p jsonb) RETURNS jsonb
S:2602     LANGUAGE plpgsql SECURITY DEFINER
S:2603     SET search_path TO 'public'
S:2604     AS $$
S:2609   if not public.has_permission('badges.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2610   if coalesce(trim(p->>'name_ar'), '') = '' or coalesce(trim(p->>'name_en'), '') = '' then
S:2613   if p_kind = 'badge' and jsonb_array_length(coalesce(p->'goals', '[]'::jsonb)) = 0 then
S:2617   if p_kind = 'level' then
S:2618     if v_id is null then
S:2637       if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2642     if v_id is null then
S:2655       if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2670   if p_kind = 'level' then
S:25899 REVOKE ALL ON FUNCTION public.fn_admin_save_achievement(p_kind text, p jsonb) FROM PUBLIC;
S:25900 GRANT ALL ON FUNCTION public.fn_admin_save_achievement(p_kind text, p jsonb) TO authenticated;
S:25901 GRANT ALL ON FUNCTION public.fn_admin_save_achievement(p_kind text, p jsonb) TO service_role;
```

## public.fn_admin_save_email_template — S:2697

```sql
S:2697 CREATE FUNCTION public.fn_admin_save_email_template(p_key text, p_subject_ar text, p_subject_en text, p_html_ar text, p_html_en text) RETURNS jsonb
S:2698     LANGUAGE plpgsql SECURITY DEFINER
S:2699     SET search_path TO 'public'
S:2700     AS $$
S:2702   if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
S:2703   if exists(select 1 from public.email_templates where key=p_key and content_ar is not null) then
S:25908 REVOKE ALL ON FUNCTION public.fn_admin_save_email_template(p_key text, p_subject_ar text, p_subject_en text, p_html_ar text, p_html_en text) FROM PUBLIC;
S:25909 GRANT ALL ON FUNCTION public.fn_admin_save_email_template(p_key text, p_subject_ar text, p_subject_en text, p_html_ar text, p_html_en text) TO authenticated;
S:25910 GRANT ALL ON FUNCTION public.fn_admin_save_email_template(p_key text, p_subject_ar text, p_subject_en text, p_html_ar text, p_html_en text) TO service_role;
```

## public.fn_admin_service_order — S:2714

```sql
S:2714 CREATE FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:2715     LANGUAGE plpgsql SECURITY DEFINER
S:2716     SET search_path TO 'public'
S:2717     AS $_$
S:2722   if not public.has_permission('services.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2724   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2726   if p_action = 'quote' then
S:2727     if v_order.status not in ('awaiting_quote', 'pending_payment') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2729     if v_amount is null or v_amount <= 0 then return jsonb_build_object('ok', false, 'reason', 'bad_amount'); end if;
S:2734   elsif p_action = 'schedule' then
S:2735     if v_order.status not in ('new', 'scheduled') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2737     if v_when is null then return jsonb_build_object('ok', false, 'reason', 'date_required'); end if;
S:2741   elsif p_action = 'start' then
S:2742     if v_order.status not in ('new', 'scheduled') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2746   elsif p_action = 'deliver' then
S:2747     if v_order.status not in ('new', 'scheduled', 'in_progress', 'delivered') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2752     if coalesce(array_length(v_files, 1), 0) + coalesce(array_length(v_links, 1), 0) = 0 then
S:2761   elsif p_action = 'complete' then
S:2762     if v_order.status not in ('delivered', 'in_progress') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2765   elsif p_action = 'note' then
S:2766     if v_note is null then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
S:2768     if coalesce((p_payload->>'notify')::boolean, false) then
S:2771   elsif p_action = 'reject' then
S:2772     if v_order.status in ('completed', 'cancelled', 'rejected') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
S:2773     if v_note is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:2775     if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 then
S:25917 REVOKE ALL ON FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb) FROM PUBLIC;
S:25918 GRANT ALL ON FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb) TO authenticated;
S:25919 GRANT ALL ON FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb) TO service_role;
```

## public.fn_admin_set_commission — S:2795

```sql
S:2795 CREATE FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) RETURNS jsonb
S:2796     LANGUAGE plpgsql SECURITY DEFINER
S:2797     SET search_path TO 'public'
S:2798     AS $$
S:2801   if not public.is_admin() then
S:2802     raise exception 'forbidden_admin_only' using errcode = '42501';
S:2804   if p_percent is null or p_percent < 0 or p_percent > 100 then
S:2805     raise exception 'percent_out_of_range';
S:2808   if not found then raise exception 'category_not_found'; end if;
S:2809   if v_cat.depth = 1 then raise exception 'root_category'; end if;
S:2813   values (p_category, p_percent, auth.uid(), now())
S:2818   values (auth.uid(), 'admin.commission.set', 'category_commissions', p_category::text,
S:25926 REVOKE ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) FROM PUBLIC;
S:25927 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) TO authenticated;
S:25928 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) TO service_role;
S:25935 REVOKE ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) FROM PUBLIC;
S:25936 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) TO authenticated;
S:25937 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) TO service_role;
```

## public.fn_admin_set_commission — S:2829

```sql
S:2829 CREATE FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric DEFAULT NULL::numeric, p_overrides jsonb DEFAULT NULL::jsonb) RETURNS jsonb
S:2830     LANGUAGE plpgsql SECURITY DEFINER
S:2831     SET search_path TO 'public'
S:2832     AS $$
S:2837   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2839   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2842   if p_mode = 'fixed' or v_mode not in ('inherit', 'category') then
S:2846   if p_overrides is not null then
S:2847     if jsonb_typeof(p_overrides) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
S:2855       if not (item ? 'percent') or (percent is not null and (percent < 0 or percent > 100 or percent <> round(percent, 2))) then
S:2858       if not exists (
S:2866   if p_mode is not null then
S:2872   if p_overrides is not null then
S:2876       if percent is null then
S:25926 REVOKE ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) FROM PUBLIC;
S:25927 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) TO authenticated;
S:25928 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) TO service_role;
S:25935 REVOKE ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) FROM PUBLIC;
S:25936 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) TO authenticated;
S:25937 GRANT ALL ON FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric, p_overrides jsonb) TO service_role;
```

## public.fn_admin_set_email_template_active — S:2895

```sql
S:2895 CREATE FUNCTION public.fn_admin_set_email_template_active(p_key text, p_active boolean) RETURNS jsonb
S:2896     LANGUAGE plpgsql SECURITY DEFINER
S:2897     SET search_path TO 'public'
S:2898     AS $$
S:2900   if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
S:2901   if p_key like 'auth:%' then return jsonb_build_object('ok',false,'reason','security_required'); end if;
S:2902   update public.email_templates set is_active=p_active,revision=revision+1,updated_at=now(),updated_by=auth.uid() where key=p_key;
S:2903   if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
S:25944 GRANT ALL ON FUNCTION public.fn_admin_set_email_template_active(p_key text, p_active boolean) TO anon;
S:25945 GRANT ALL ON FUNCTION public.fn_admin_set_email_template_active(p_key text, p_active boolean) TO authenticated;
S:25946 GRANT ALL ON FUNCTION public.fn_admin_set_email_template_active(p_key text, p_active boolean) TO service_role;
```

## public.fn_admin_set_home_picks — S:2913

```sql
S:2913 CREATE FUNCTION public.fn_admin_set_home_picks(p_product uuid, p_sections text[], p_starts timestamp with time zone DEFAULT NULL::timestamp with time zone, p_ends timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
S:2914     LANGUAGE plpgsql SECURITY DEFINER
S:2915     SET search_path TO 'public'
S:2916     AS $$
S:2919   if not (public.is_admin() or public.has_permission('products.review')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2920   if not exists (select 1 from public.products where id = p_product) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:2921   if exists (select 1 from unnest(v_secs) s where s not in ('featured', 'best', 'discounts', 'best_selling', 'top_rated', 'recent')) then
S:2924   if p_starts is not null and p_ends is not null and p_ends <= p_starts then return jsonb_build_object('ok', false, 'reason', 'bad_period'); end if;
S:25953 REVOKE ALL ON FUNCTION public.fn_admin_set_home_picks(p_product uuid, p_sections text[], p_starts timestamp with time zone, p_ends timestamp with time zone) FROM PUBLIC;
S:25954 GRANT ALL ON FUNCTION public.fn_admin_set_home_picks(p_product uuid, p_sections text[], p_starts timestamp with time zone, p_ends timestamp with time zone) TO authenticated;
S:25955 GRANT ALL ON FUNCTION public.fn_admin_set_home_picks(p_product uuid, p_sections text[], p_starts timestamp with time zone, p_ends timestamp with time zone) TO service_role;
```

## public.fn_admin_set_messaging_secret — S:2940

```sql
S:2940 CREATE FUNCTION public.fn_admin_set_messaging_secret(p_name text, p_value text) RETURNS jsonb
S:2941     LANGUAGE plpgsql SECURITY DEFINER
S:2942     SET search_path TO 'public'
S:2943     AS $$
S:2946   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:2947   if p_name not in ('rasvio_api_key', 'rasvio_webhook_secret') then return jsonb_build_object('ok', false, 'reason', 'bad_name'); end if;
S:2950   if v_val = '' then
S:2951     if v_id is not null then delete from vault.secrets where id = v_id; end if;
S:2954   if char_length(v_val) < 12 or char_length(v_val) > 512 or v_val ~ '\s' then
S:2957   if v_id is null then
S:25962 REVOKE ALL ON FUNCTION public.fn_admin_set_messaging_secret(p_name text, p_value text) FROM PUBLIC;
S:25963 GRANT ALL ON FUNCTION public.fn_admin_set_messaging_secret(p_name text, p_value text) TO authenticated;
S:25964 GRANT ALL ON FUNCTION public.fn_admin_set_messaging_secret(p_name text, p_value text) TO service_role;
```

## public.fn_admin_set_order_status — S:2970

```sql
S:2970 CREATE FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text) RETURNS void
S:2971     LANGUAGE plpgsql SECURITY DEFINER
S:2972     SET search_path TO 'public'
S:2973     AS $$
S:2976   if not public.has_permission('orders.edit') then
S:2977     raise exception 'forbidden_admin_only' using errcode = '42501';
S:2980   if not found then raise exception 'order_not_found'; end if;
S:2981   if v_old <> p_status then
S:2984     values (p_order_id, p_status, auth.uid(), p_reason);
S:25971 REVOKE ALL ON FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text) FROM PUBLIC;
S:25972 GRANT ALL ON FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text) TO authenticated;
S:25973 GRANT ALL ON FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text) TO service_role;
```

## public.fn_admin_set_role — S:2993

```sql
S:2993 CREATE FUNCTION public.fn_admin_set_role(p_user_id uuid, p_new_role text) RETURNS void
S:2994     LANGUAGE plpgsql SECURITY DEFINER
S:2995     SET search_path TO 'public'
S:2996     AS $$
S:2999   if not public.has_permission('users.edit') then
S:3000     raise exception 'not allowed: caller cannot change roles' using errcode = '42501';
S:3002   if p_user_id = auth.uid() then
S:3003     raise exception 'not allowed: nobody changes their own role' using errcode = '42501';
S:3006   if v_base is null then
S:3007     raise exception 'invalid role %', p_new_role;
S:3010   if not found then raise exception 'target profile not found'; end if;
S:3011   if v_old = 'admin' then
S:3012     raise exception 'not allowed: an admin role cannot be changed by another admin' using errcode = '42501';
S:3014   if (v_old in ('admin', 'staff') or v_base in ('admin', 'staff')) and not public.is_admin() then
S:3015     raise exception 'not allowed: only an admin can change admin or staff roles' using errcode = '42501';
S:3018   if v_base <> 'staff' then delete from public.user_permissions where user_id = p_user_id; end if;
S:3020   values (auth.uid(), 'role.change', 'profiles', p_user_id::text,
S:25980 REVOKE ALL ON FUNCTION public.fn_admin_set_role(p_user_id uuid, p_new_role text) FROM PUBLIC;
S:25981 GRANT ALL ON FUNCTION public.fn_admin_set_role(p_user_id uuid, p_new_role text) TO authenticated;
S:25982 GRANT ALL ON FUNCTION public.fn_admin_set_role(p_user_id uuid, p_new_role text) TO service_role;
```

## public.fn_admin_set_role_permissions — S:3029

```sql
S:3029 CREATE FUNCTION public.fn_admin_set_role_permissions(p_slug text, p_permissions jsonb) RETURNS jsonb
S:3030     LANGUAGE plpgsql SECURITY DEFINER
S:3031     SET search_path TO 'public'
S:3032     AS $_$
S:3035   if not public.is_admin() then -- ranks: admins only
S:3036     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3038   if p_slug in ('admin', 'vendor', 'customer') then return jsonb_build_object('ok', false, 'reason', 'system_role'); end if;
S:3040   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3042                         where k ~ '^[a-z_]+\.[a-z_]+$' and (public.is_admin() or k <> 'staff.manage')), '[]'::jsonb);
S:25989 REVOKE ALL ON FUNCTION public.fn_admin_set_role_permissions(p_slug text, p_permissions jsonb) FROM PUBLIC;
S:25990 GRANT ALL ON FUNCTION public.fn_admin_set_role_permissions(p_slug text, p_permissions jsonb) TO authenticated;
S:25991 GRANT ALL ON FUNCTION public.fn_admin_set_role_permissions(p_slug text, p_permissions jsonb) TO service_role;
```

## public.fn_admin_set_setting — S:3053

```sql
S:3053 CREATE FUNCTION public.fn_admin_set_setting(p_key text, p_value jsonb) RETURNS jsonb
S:3054     LANGUAGE plpgsql SECURITY DEFINER
S:3055     SET search_path TO 'public'
S:3056     AS $_$
S:3059   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3060   if p_key !~ '^[a-z0-9_.]{2,60}$' then return jsonb_build_object('ok', false, 'reason', 'bad_key'); end if;
S:25998 REVOKE ALL ON FUNCTION public.fn_admin_set_setting(p_key text, p_value jsonb) FROM PUBLIC;
S:25999 GRANT ALL ON FUNCTION public.fn_admin_set_setting(p_key text, p_value jsonb) TO authenticated;
S:26000 GRANT ALL ON FUNCTION public.fn_admin_set_setting(p_key text, p_value jsonb) TO service_role;
```

## public.fn_admin_set_staff_role — S:3074

```sql
S:3074 CREATE FUNCTION public.fn_admin_set_staff_role(p_user uuid, p_role text) RETURNS jsonb
S:3075     LANGUAGE plpgsql SECURITY DEFINER
S:3076     SET search_path TO 'public'
S:3077     AS $$
S:3079   if p_user = auth.uid() or not public.is_admin() then -- ranks: admins only
S:3080     raise exception 'not allowed' using errcode = '42501';
S:3082   if coalesce(p_role, 'staff') <> 'staff' and not exists (select 1 from public.roles where slug = p_role and not is_system) then
S:3086   if not found then return jsonb_build_object('ok', false, 'reason', 'not_staff'); end if;
S:3088   values (auth.uid(), 'staff.role', 'profiles', p_user::text, jsonb_build_object('staff_role', p_role));
S:26007 GRANT ALL ON FUNCTION public.fn_admin_set_staff_role(p_user uuid, p_role text) TO anon;
S:26008 GRANT ALL ON FUNCTION public.fn_admin_set_staff_role(p_user uuid, p_role text) TO authenticated;
S:26009 GRANT ALL ON FUNCTION public.fn_admin_set_staff_role(p_user uuid, p_role text) TO service_role;
```

## public.fn_admin_set_user_permissions — S:3097

```sql
S:3097 CREATE FUNCTION public.fn_admin_set_user_permissions(p_user uuid, p_grants text[], p_revokes text[]) RETURNS jsonb
S:3098     LANGUAGE plpgsql SECURITY DEFINER
S:3099     SET search_path TO 'public'
S:3100     AS $_$
S:3103   if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if; -- ranks: admins only
S:3104   if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
S:3106   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3107   if v_role <> 'staff' then return jsonb_build_object('ok', false, 'reason', 'not_staff'); end if;
S:3109   if p_user = auth.uid() and not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
S:3110   if exists (select 1 from unnest(coalesce(p_grants, '{}') || coalesce(p_revokes, '{}')) k where k !~ '^[a-z_]+\.[a-z_]+$') then
S:26016 REVOKE ALL ON FUNCTION public.fn_admin_set_user_permissions(p_user uuid, p_grants text[], p_revokes text[]) FROM PUBLIC;
S:26017 GRANT ALL ON FUNCTION public.fn_admin_set_user_permissions(p_user uuid, p_grants text[], p_revokes text[]) TO authenticated;
S:26018 GRANT ALL ON FUNCTION public.fn_admin_set_user_permissions(p_user uuid, p_grants text[], p_revokes text[]) TO service_role;
```

## public.fn_admin_set_user_status — S:3130

```sql
S:3130 CREATE FUNCTION public.fn_admin_set_user_status(p_user uuid, p_status text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:3131     LANGUAGE plpgsql SECURITY DEFINER
S:3132     SET search_path TO 'public'
S:3133     AS $$
S:3136   if not public.has_permission('users.block') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3137   if p_status not in ('active', 'blocked') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
S:3138   if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
S:3140   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3141   if v_role = 'admin' then return jsonb_build_object('ok', false, 'reason', 'higher_rank'); end if; -- admin accounts are out of reach
S:3142   if v_role in ('admin', 'staff') and not public.is_admin() then
S:3143     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3145   if p_status = 'blocked' and v_role = 'admin'
S:3151   if p_status = 'blocked' then delete from auth.sessions where user_id = p_user; end if;
S:26025 REVOKE ALL ON FUNCTION public.fn_admin_set_user_status(p_user uuid, p_status text, p_reason text) FROM PUBLIC;
S:26026 GRANT ALL ON FUNCTION public.fn_admin_set_user_status(p_user uuid, p_status text, p_reason text) TO authenticated;
S:26027 GRANT ALL ON FUNCTION public.fn_admin_set_user_status(p_user uuid, p_status text, p_reason text) TO service_role;
```

## public.fn_admin_set_vendor_hidden — S:3162

```sql
S:3162 CREATE FUNCTION public.fn_admin_set_vendor_hidden(p_vendor uuid, p_hidden boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:3163     LANGUAGE plpgsql SECURITY DEFINER
S:3164     SET search_path TO 'public'
S:3165     AS $$
S:3168   if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3175   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:26034 REVOKE ALL ON FUNCTION public.fn_admin_set_vendor_hidden(p_vendor uuid, p_hidden boolean, p_reason text) FROM PUBLIC;
S:26035 GRANT ALL ON FUNCTION public.fn_admin_set_vendor_hidden(p_vendor uuid, p_hidden boolean, p_reason text) TO authenticated;
S:26036 GRANT ALL ON FUNCTION public.fn_admin_set_vendor_hidden(p_vendor uuid, p_hidden boolean, p_reason text) TO service_role;
```

## public.fn_admin_set_verification — S:3193

```sql
S:3193 CREATE FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:3194     LANGUAGE plpgsql SECURITY DEFINER
S:3195     SET search_path TO 'public'
S:3196     AS $$
S:3199   if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3200   if p_status not in ('submitted', 'needs_changes', 'verified') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
S:3201   if p_status = 'needs_changes' and coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
S:3205     reviewed_by = auth.uid(), reviewed_at = now()
S:3207   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3208   if p_status = 'verified' then
S:26043 REVOKE ALL ON FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text) FROM PUBLIC;
S:26044 GRANT ALL ON FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text) TO authenticated;
S:26045 GRANT ALL ON FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text) TO service_role;
```

## public.fn_admin_stop_ad_order — S:3228

```sql
S:3228 CREATE FUNCTION public.fn_admin_stop_ad_order(p_order_id uuid) RETURNS jsonb
S:3229     LANGUAGE plpgsql SECURITY DEFINER
S:3230     SET search_path TO 'public'
S:3231     AS $$
S:3233   if not (public.is_admin() or public.has_permission('ads.manage')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:26052 GRANT ALL ON FUNCTION public.fn_admin_stop_ad_order(p_order_id uuid) TO anon;
S:26053 GRANT ALL ON FUNCTION public.fn_admin_stop_ad_order(p_order_id uuid) TO authenticated;
S:26054 GRANT ALL ON FUNCTION public.fn_admin_stop_ad_order(p_order_id uuid) TO service_role;
```

## public.fn_admin_suspend_vendor — S:3245

```sql
S:3245 CREATE FUNCTION public.fn_admin_suspend_vendor(p_vendor uuid, p_reason text) RETURNS jsonb
S:3246     LANGUAGE plpgsql SECURITY DEFINER
S:3247     SET search_path TO 'public'
S:3248     AS $$
S:3251   if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3252   if coalesce(trim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:3257     reviewed_by = auth.uid(), reviewed_at = now()
S:3259   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:26061 REVOKE ALL ON FUNCTION public.fn_admin_suspend_vendor(p_vendor uuid, p_reason text) FROM PUBLIC;
S:26062 GRANT ALL ON FUNCTION public.fn_admin_suspend_vendor(p_vendor uuid, p_reason text) TO authenticated;
S:26063 GRANT ALL ON FUNCTION public.fn_admin_suspend_vendor(p_vendor uuid, p_reason text) TO service_role;
```

## public.fn_admin_unconfirmed — S:3274

```sql
S:3274 CREATE FUNCTION public.fn_admin_unconfirmed(p_ids uuid[]) RETURNS uuid[]
S:3275     LANGUAGE sql STABLE SECURITY DEFINER
S:3276     SET search_path TO 'public'
S:3277     AS $$
S:3281     and (public.has_permission('users.view') or public.is_admin());
S:26070 REVOKE ALL ON FUNCTION public.fn_admin_unconfirmed(p_ids uuid[]) FROM PUBLIC;
S:26071 GRANT ALL ON FUNCTION public.fn_admin_unconfirmed(p_ids uuid[]) TO authenticated;
S:26072 GRANT ALL ON FUNCTION public.fn_admin_unconfirmed(p_ids uuid[]) TO service_role;
```

## public.fn_admin_update_role — S:3289

```sql
S:3289 CREATE FUNCTION public.fn_admin_update_role(p_slug text, p_name_ar text, p_name_en text) RETURNS jsonb
S:3290     LANGUAGE plpgsql SECURITY DEFINER
S:3291     SET search_path TO 'public'
S:3292     AS $$
S:3294   if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3297   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:26079 GRANT ALL ON FUNCTION public.fn_admin_update_role(p_slug text, p_name_ar text, p_name_en text) TO anon;
S:26080 GRANT ALL ON FUNCTION public.fn_admin_update_role(p_slug text, p_name_ar text, p_name_en text) TO authenticated;
S:26081 GRANT ALL ON FUNCTION public.fn_admin_update_role(p_slug text, p_name_ar text, p_name_en text) TO service_role;
```

## public.fn_admin_user_counts — S:3306

```sql
S:3306 CREATE FUNCTION public.fn_admin_user_counts() RETURNS jsonb
S:3307     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:3308     SET search_path TO 'public'
S:3309     AS $$
S:3311   if not public.has_permission('users.view') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:26088 REVOKE ALL ON FUNCTION public.fn_admin_user_counts() FROM PUBLIC;
S:26089 GRANT ALL ON FUNCTION public.fn_admin_user_counts() TO authenticated;
S:26090 GRANT ALL ON FUNCTION public.fn_admin_user_counts() TO service_role;
```

## public.fn_admin_vendor_commission_editor — S:3327

```sql
S:3327 CREATE FUNCTION public.fn_admin_vendor_commission_editor(p_vendor_id uuid) RETURNS jsonb
S:3328     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:3329     SET search_path TO 'public'
S:3330     AS $$
S:3333   if not (public.is_admin() or public.has_permission('users.view') or public.has_permission('vendors.view')) then
S:3334     raise exception 'forbidden' using errcode = '42501';
S:3337   if not found then return null; end if;
S:26097 REVOKE ALL ON FUNCTION public.fn_admin_vendor_commission_editor(p_vendor_id uuid) FROM PUBLIC;
S:26098 GRANT ALL ON FUNCTION public.fn_admin_vendor_commission_editor(p_vendor_id uuid) TO authenticated;
S:26099 GRANT ALL ON FUNCTION public.fn_admin_vendor_commission_editor(p_vendor_id uuid) TO service_role;
```

## public.fn_admin_vendor_overview — S:3355

```sql
S:3355 CREATE FUNCTION public.fn_admin_vendor_overview(p_vendor uuid) RETURNS jsonb
S:3356     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:3357     SET search_path TO 'public'
S:3358     AS $$
S:3362   if not public.has_permission('vendors.view') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:26106 REVOKE ALL ON FUNCTION public.fn_admin_vendor_overview(p_vendor uuid) FROM PUBLIC;
S:26107 GRANT ALL ON FUNCTION public.fn_admin_vendor_overview(p_vendor uuid) TO authenticated;
S:26108 GRANT ALL ON FUNCTION public.fn_admin_vendor_overview(p_vendor uuid) TO service_role;
```

## public.fn_admin_vendor_summary — S:3412

```sql
S:3412 CREATE FUNCTION public.fn_admin_vendor_summary(p_vendor uuid) RETURNS jsonb
S:3413     LANGUAGE sql STABLE
S:3414     SET search_path TO 'public'
S:3415     AS $$
S:26115 REVOKE ALL ON FUNCTION public.fn_admin_vendor_summary(p_vendor uuid) FROM PUBLIC;
S:26116 GRANT ALL ON FUNCTION public.fn_admin_vendor_summary(p_vendor uuid) TO authenticated;
S:26117 GRANT ALL ON FUNCTION public.fn_admin_vendor_summary(p_vendor uuid) TO service_role;
```

## public.fn_admin_verify_vendor — S:3443

```sql
S:3443 CREATE FUNCTION public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:3444     LANGUAGE plpgsql SECURITY DEFINER
S:3445     SET search_path TO 'public'
S:3446     AS $$
S:3450   if not (public.has_permission('vendors.verify') or public.has_permission('vendors.verify')) then
S:3451     raise exception 'not allowed: verifier permission required' using errcode = '42501';
S:3453   if p_decision not in ('approve', 'reject') then
S:3454     raise exception 'invalid decision';
S:3457   if v_vendor.id is null then
S:3458     raise exception 'vendor not found';
S:3464     reviewed_by = auth.uid(),
S:3469   if p_decision = 'approve' then
S:3482   values (auth.uid(), 'vendor.verify', 'vendors', v_vendor.id::text,
S:26124 REVOKE ALL ON FUNCTION public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text) FROM PUBLIC;
S:26125 GRANT ALL ON FUNCTION public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text) TO authenticated;
S:26126 GRANT ALL ON FUNCTION public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text) TO service_role;
```

## public.fn_admin_waive_penalty — S:3493

```sql
S:3493 CREATE FUNCTION public.fn_admin_waive_penalty(p_penalty_id uuid, p_reason text) RETURNS jsonb
S:3494     LANGUAGE plpgsql SECURITY DEFINER
S:3495     SET search_path TO 'public'
S:3496     AS $$
S:3499   if not public.has_permission('penalties.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:3501   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3502   if v_pen.status = 'waived' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
S:3505      set status = 'waived', waived_by = auth.uid(), waived_at = now()
S:26133 REVOKE ALL ON FUNCTION public.fn_admin_waive_penalty(p_penalty_id uuid, p_reason text) FROM PUBLIC;
S:26134 GRANT ALL ON FUNCTION public.fn_admin_waive_penalty(p_penalty_id uuid, p_reason text) TO authenticated;
S:26135 GRANT ALL ON FUNCTION public.fn_admin_waive_penalty(p_penalty_id uuid, p_reason text) TO service_role;
```

## public.fn_admin_wallet_adjust — S:3522

```sql
S:3522 CREATE FUNCTION public.fn_admin_wallet_adjust(p_user uuid, p_amount bigint, p_reason text, p_op uuid DEFAULT NULL::uuid) RETURNS jsonb
S:3523     LANGUAGE plpgsql SECURITY DEFINER
S:3524     SET search_path TO 'public'
S:3525     AS $$
S:3528   if not public.has_permission('refunds.manage') then
S:3529     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3531   if p_user is null or p_amount is null or p_amount = 0 then
S:3534   if coalesce(trim(p_reason), '') = '' then
S:3539   if p_op is not null and exists (select 1 from public.customer_wallet_transactions t
S:3549   if p_amount < 0 and v_balance + p_amount < 0 then
S:3555   if coalesce((v_res->>'ok')::boolean, false) and not (v_res ? 'duplicate') then
S:26142 REVOKE ALL ON FUNCTION public.fn_admin_wallet_adjust(p_user uuid, p_amount bigint, p_reason text, p_op uuid) FROM PUBLIC;
S:26143 GRANT ALL ON FUNCTION public.fn_admin_wallet_adjust(p_user uuid, p_amount bigint, p_reason text, p_op uuid) TO authenticated;
S:26144 GRANT ALL ON FUNCTION public.fn_admin_wallet_adjust(p_user uuid, p_amount bigint, p_reason text, p_op uuid) TO service_role;
```

## public.fn_admin_wallet_gift — S:3578

```sql
S:3578 CREATE FUNCTION public.fn_admin_wallet_gift(p_user uuid, p_amount bigint, p_expires_at timestamp with time zone, p_reason text, p_op uuid DEFAULT NULL::uuid) RETURNS jsonb
S:3579     LANGUAGE plpgsql SECURITY DEFINER
S:3580     SET search_path TO 'public'
S:3581     AS $$
S:3584   if not public.has_permission('refunds.manage') then
S:3585     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3587   if p_user is null or p_amount is null or p_amount <= 0 then
S:3591   if p_op is not null then
S:3593     if found then
S:3597   if p_expires_at is null or p_expires_at <= now() then
S:3600   if coalesce(trim(p_reason), '') = '' then
S:3605   values (p_user, p_amount, p_amount, p_expires_at, left(trim(p_reason), 500), 'active', auth.uid(), p_op)
S:3608   if v_gift is null then
S:26151 REVOKE ALL ON FUNCTION public.fn_admin_wallet_gift(p_user uuid, p_amount bigint, p_expires_at timestamp with time zone, p_reason text, p_op uuid) FROM PUBLIC;
S:26152 GRANT ALL ON FUNCTION public.fn_admin_wallet_gift(p_user uuid, p_amount bigint, p_expires_at timestamp with time zone, p_reason text, p_op uuid) TO authenticated;
S:26153 GRANT ALL ON FUNCTION public.fn_admin_wallet_gift(p_user uuid, p_amount bigint, p_expires_at timestamp with time zone, p_reason text, p_op uuid) TO service_role;
```

## public.fn_admin_wallet_gift_cancel — S:3633

```sql
S:3633 CREATE FUNCTION public.fn_admin_wallet_gift_cancel(p_gift_id uuid, p_reason text) RETURNS jsonb
S:3634     LANGUAGE plpgsql SECURITY DEFINER
S:3635     SET search_path TO 'public'
S:3636     AS $$
S:3639   if not public.has_permission('refunds.manage') then
S:3640     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3642   if coalesce(trim(p_reason), '') = '' then
S:3647   if v_user is not null then
S:3651   if not found then
S:3654   if g.status <> 'active' then
S:3657   if g.remaining_piastres > 0 then
S:26160 REVOKE ALL ON FUNCTION public.fn_admin_wallet_gift_cancel(p_gift_id uuid, p_reason text) FROM PUBLIC;
S:26161 GRANT ALL ON FUNCTION public.fn_admin_wallet_gift_cancel(p_gift_id uuid, p_reason text) TO authenticated;
S:26162 GRANT ALL ON FUNCTION public.fn_admin_wallet_gift_cancel(p_gift_id uuid, p_reason text) TO service_role;
```

## public.fn_admin_withdrawal_decision — S:3675

```sql
S:3675 CREATE FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:3676     LANGUAGE plpgsql SECURITY DEFINER
S:3677     SET search_path TO 'public'
S:3678     AS $$
S:3681   if not public.has_permission('withdrawals.manage') then
S:3682     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3684   if p_decision not in ('approve','cancel') then
S:3688   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3689   if p_decision = 'approve' and exists (select 1 from public.vendors where id = v_w.vendor_id and status = 'suspended') then
S:3692   if v_w.status <> 'pending' then
S:3696   if p_decision = 'approve' then
S:3698        set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), paid_at = now()
S:3702        set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now(),
S:3705     if not exists (select 1 from public.wallet_transactions
S:3710               'Withdrawal cancelled by admin — hold restored', auth.uid());
S:26169 GRANT ALL ON FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text) TO anon;
S:26170 GRANT ALL ON FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text) TO authenticated;
S:26171 GRANT ALL ON FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text) TO service_role;
```

## public.fn_ads_notify_admins — S:3758

```sql
S:3758 CREATE FUNCTION public.fn_ads_notify_admins(p_order public.ad_orders) RETURNS void
S:3759     LANGUAGE plpgsql SECURITY DEFINER
S:3760     SET search_path TO 'public'
S:3761     AS $$
S:26187 REVOKE ALL ON FUNCTION public.fn_ads_notify_admins(p_order public.ad_orders) FROM PUBLIC;
S:26188 GRANT ALL ON FUNCTION public.fn_ads_notify_admins(p_order public.ad_orders) TO service_role;
```

## public.fn_apply_coupon — S:3777

```sql
S:3777 CREATE FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb) RETURNS jsonb
S:3778     LANGUAGE plpgsql SECURITY DEFINER
S:3779     SET search_path TO 'public'
S:3780     AS $$
S:3789   if c is null or c.status <> 'active' then
S:3792   if (c.starts_at is not null and c.starts_at > now())
S:3796   if c.max_uses_total is not null then
S:3798     if v_uses_total >= c.max_uses_total then
S:3802   if c.max_uses_per_user is not null and auth.uid() is not null then
S:3804       where coupon_id = c.id and user_id = auth.uid();
S:3805     if v_uses_user >= c.max_uses_per_user then
S:3813   if v_subtotal < c.min_subtotal_piastres then
S:3821     if c.exclude_sale_items and v_on_sale then
S:3825     if v_has_include then
S:3834     if exists (
S:3845     if v_scope_ok then
S:3852   if v_eligible = 0 then
S:3856   if c.type = 'percent' then
S:3858   elsif c.type = 'commission_percent' then
S:3863       if c.exclude_sale_items and coalesce((v_line->>'on_sale')::boolean, false) then
S:3866       if not c_scope_ok(c.id, v_line) then
S:3881   if c.max_discount_piastres is not null and v_discount > c.max_discount_piastres then
S:3884   if c.type <> 'commission_percent' and v_discount > v_subtotal then
S:26195 REVOKE ALL ON FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb) FROM PUBLIC;
S:26196 GRANT ALL ON FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb) TO authenticated;
S:26197 GRANT ALL ON FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb) TO service_role;
```

## public.fn_approve_vendor_shipping — S:3902

```sql
S:3902 CREATE FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer DEFAULT 0, p_note text DEFAULT NULL::text) RETURNS jsonb
S:3903     LANGUAGE plpgsql SECURITY DEFINER
S:3904     SET search_path TO 'public'
S:3905     AS $$
S:3912   if not public.has_permission('shipping.manage') then
S:3913     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:3915   if p_decision not in ('approve','reject') then
S:3919   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:3920   if v_group.vendor_ship_status <> 'pending_admin' then
S:3925   if p_decision = 'approve' then
S:3926     if coalesce(p_shipping_piastres, 0) < 0 then
S:3930     if p_shipping_piastres > 0 then
S:3936       if not coalesce((v_res->>'ok')::boolean, false) then
S:3945     if length(trim(coalesce(p_note, ''))) = 0 then
S:3958           auth.uid());
S:3965   if not v_other_pending then
S:26204 REVOKE ALL ON FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer, p_note text) FROM PUBLIC;
S:26205 GRANT ALL ON FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer, p_note text) TO authenticated;
S:26206 GRANT ALL ON FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer, p_note text) TO service_role;
```

## public.fn_archive_product — S:3991

```sql
S:3991 CREATE FUNCTION public.fn_archive_product(p_product_id uuid) RETURNS jsonb
S:3992     LANGUAGE plpgsql SECURITY DEFINER
S:3993     SET search_path TO 'public'
S:3994     AS $$
S:3996   v_user uuid := auth.uid();
S:4000   if v_user is null then
S:4001     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:4003   if not exists (
S:4007     raise exception 'not allowed: not your product' using errcode = '42501';
S:26213 REVOKE ALL ON FUNCTION public.fn_archive_product(p_product_id uuid) FROM PUBLIC;
S:26214 GRANT ALL ON FUNCTION public.fn_archive_product(p_product_id uuid) TO authenticated;
S:26215 GRANT ALL ON FUNCTION public.fn_archive_product(p_product_id uuid) TO service_role;
```

## public.fn_assert_my_store_operational — S:4020

```sql
S:4020 CREATE FUNCTION public.fn_assert_my_store_operational() RETURNS void
S:4021     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:4022     SET search_path TO 'public'
S:4023     AS $$
S:4025   if public.is_admin() then return; end if;
S:4026   if exists (select 1 from public.vendors where owner_id = auth.uid() and status = 'suspended') then
S:4027     raise exception 'store_suspended' using errcode = 'P0001', hint = 'This store is suspended; contact the administration.';
S:26222 REVOKE ALL ON FUNCTION public.fn_assert_my_store_operational() FROM PUBLIC;
S:26223 GRANT ALL ON FUNCTION public.fn_assert_my_store_operational() TO authenticated;
S:26224 GRANT ALL ON FUNCTION public.fn_assert_my_store_operational() TO service_role;
```

## public.fn_attr_in_template — S:4037

```sql
S:4037 CREATE FUNCTION public.fn_attr_in_template(p_attribute uuid, p_leaf uuid) RETURNS boolean
S:4038     LANGUAGE sql STABLE SECURITY DEFINER
S:4039     SET search_path TO 'public'
S:4040     AS $$
S:26231 GRANT ALL ON FUNCTION public.fn_attr_in_template(p_attribute uuid, p_leaf uuid) TO anon;
S:26232 GRANT ALL ON FUNCTION public.fn_attr_in_template(p_attribute uuid, p_leaf uuid) TO authenticated;
S:26233 GRANT ALL ON FUNCTION public.fn_attr_in_template(p_attribute uuid, p_leaf uuid) TO service_role;
```

## public.fn_attribute_leaf_category — S:4055

```sql
S:4055 CREATE FUNCTION public.fn_attribute_leaf_category() RETURNS trigger
S:4056     LANGUAGE plpgsql
S:4057     AS $$
S:4058 declare kids int;
S:4061   if new.category_id is null then
S:4065   if kids > 0 then
S:4066     raise exception 'attribute_category_not_leaf: attributes attach to leaf categories only';
S:26240 GRANT ALL ON FUNCTION public.fn_attribute_leaf_category() TO anon;
S:26241 GRANT ALL ON FUNCTION public.fn_attribute_leaf_category() TO authenticated;
S:26242 GRANT ALL ON FUNCTION public.fn_attribute_leaf_category() TO service_role;
```

## public.fn_attribute_option_usage — S:4077

```sql
S:4077 CREATE FUNCTION public.fn_attribute_option_usage(p_option_id uuid) RETURNS TABLE(ref_type text, ref_label text, ref_id uuid)
S:4078     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:4079     SET search_path TO 'public'
S:4080     AS $$
S:4082   if not public.has_catalog('attributes') then
S:4083     raise exception 'forbidden_admin_only' using errcode = '42501';
S:26249 REVOKE ALL ON FUNCTION public.fn_attribute_option_usage(p_option_id uuid) FROM PUBLIC;
S:26250 GRANT ALL ON FUNCTION public.fn_attribute_option_usage(p_option_id uuid) TO authenticated;
S:26251 GRANT ALL ON FUNCTION public.fn_attribute_option_usage(p_option_id uuid) TO service_role;
```

## public.fn_attribute_usage — S:4103

```sql
S:4103 CREATE FUNCTION public.fn_attribute_usage(p_attribute_id uuid) RETURNS TABLE(ref_type text, ref_label text, ref_id uuid)
S:4104     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:4105     SET search_path TO 'public'
S:4106     AS $$
S:4108   if not public.has_catalog('attributes') then
S:4109     raise exception 'forbidden_admin_only' using errcode = '42501';
S:26258 REVOKE ALL ON FUNCTION public.fn_attribute_usage(p_attribute_id uuid) FROM PUBLIC;
S:26259 GRANT ALL ON FUNCTION public.fn_attribute_usage(p_attribute_id uuid) TO authenticated;
S:26260 GRANT ALL ON FUNCTION public.fn_attribute_usage(p_attribute_id uuid) TO service_role;
```

## public.fn_audit — S:4130

```sql
S:4130 CREATE FUNCTION public.fn_audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb) RETURNS void
S:4131     LANGUAGE sql SECURITY DEFINER
S:4132     SET search_path TO 'public'
S:4133     AS $$
S:4135   values (auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after);
S:26267 REVOKE ALL ON FUNCTION public.fn_audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb) FROM PUBLIC;
S:26268 GRANT ALL ON FUNCTION public.fn_audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb) TO authenticated;
S:26269 GRANT ALL ON FUNCTION public.fn_audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb) TO service_role;
```

## public.fn_audit_catalog — S:4143

```sql
S:4143 CREATE FUNCTION public.fn_audit_catalog() RETURNS trigger
S:4144     LANGUAGE plpgsql SECURITY DEFINER
S:4145     SET search_path TO 'public'
S:4146     AS $$
S:4149   actor := auth.uid();
S:4150   if actor is null then
S:26276 GRANT ALL ON FUNCTION public.fn_audit_catalog() TO anon;
S:26277 GRANT ALL ON FUNCTION public.fn_audit_catalog() TO authenticated;
S:26278 GRANT ALL ON FUNCTION public.fn_audit_catalog() TO service_role;
```

## public.fn_audit_row — S:4171

```sql
S:4171 CREATE FUNCTION public.fn_audit_row() RETURNS trigger
S:4172     LANGUAGE plpgsql SECURITY DEFINER
S:4173     SET search_path TO 'public'
S:4174     AS $$
S:4177   actor := auth.uid();
S:4178   if actor is null then
S:26285 GRANT ALL ON FUNCTION public.fn_audit_row() TO anon;
S:26286 GRANT ALL ON FUNCTION public.fn_audit_row() TO authenticated;
S:26287 GRANT ALL ON FUNCTION public.fn_audit_row() TO service_role;
```

## public.fn_auto_levels — S:4198

```sql
S:4198 CREATE FUNCTION public.fn_auto_levels() RETURNS jsonb
S:4199     LANGUAGE sql SECURITY DEFINER
S:4200     SET search_path TO 'public'
S:4201     AS $$
S:26294 REVOKE ALL ON FUNCTION public.fn_auto_levels() FROM PUBLIC;
S:26295 GRANT ALL ON FUNCTION public.fn_auto_levels() TO service_role;
```

## public.fn_ban_vendor — S:4210

```sql
S:4210 CREATE FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:4211     LANGUAGE plpgsql SECURITY DEFINER
S:4212     SET search_path TO 'public'
S:4213     AS $$
S:4216   if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:4218   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:4219   if p_ban and (p_reason is null or length(trim(p_reason)) < 3) then
S:26302 REVOKE ALL ON FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text) FROM PUBLIC;
S:26303 GRANT ALL ON FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text) TO authenticated;
S:26304 GRANT ALL ON FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text) TO service_role;
```

## public.fn_bootstrap_profile — S:4264

```sql
S:4264 CREATE FUNCTION public.fn_bootstrap_profile() RETURNS public.profiles
S:4265     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:4266     SET search_path TO 'public'
S:4267     AS $$
S:4272   select * into v_profile from public.profiles where id = auth.uid();
S:4273   if not found then
S:4274     select email into v_email from auth.users where id = auth.uid();
S:4275     insert into public.profiles (id, email) values (auth.uid(), v_email)
S:26361 REVOKE ALL ON FUNCTION public.fn_bootstrap_profile() FROM PUBLIC;
S:26362 GRANT ALL ON FUNCTION public.fn_bootstrap_profile() TO anon;
S:26363 GRANT ALL ON FUNCTION public.fn_bootstrap_profile() TO authenticated;
S:26364 GRANT ALL ON FUNCTION public.fn_bootstrap_profile() TO service_role;
```

## public.fn_cancel_order — S:4287

```sql
S:4287 CREATE FUNCTION public.fn_cancel_order(p_order_id uuid, p_reason text) RETURNS jsonb
S:4288     LANGUAGE plpgsql SECURITY DEFINER
S:4289     SET search_path TO 'public'
S:4290     AS $$
S:4292   v_uid uuid := auth.uid();
S:4297   if v_uid is null then
S:4300   if coalesce(trim(p_reason), '') = '' then
S:4304   if not found then
S:4307   if v_order.status not in ('pending_payment', 'processing', 'on_hold') then
S:4310   if exists (select 1 from public.order_vendor_groups g
S:4337   if coalesce(v_order.wallet_paid_piastres, 0) > 0 then
S:4343   if v_card_paid > 0
S:4352         now(), 'card part of a cancelled order', auth.uid());
S:26371 REVOKE ALL ON FUNCTION public.fn_cancel_order(p_order_id uuid, p_reason text) FROM PUBLIC;
S:26372 GRANT ALL ON FUNCTION public.fn_cancel_order(p_order_id uuid, p_reason text) TO authenticated;
S:26373 GRANT ALL ON FUNCTION public.fn_cancel_order(p_order_id uuid, p_reason text) TO service_role;
```

## public.fn_cancel_order_admin — S:4367

```sql
S:4367 CREATE FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) RETURNS void
S:4368     LANGUAGE plpgsql SECURITY DEFINER
S:4369     SET search_path TO 'public'
S:4370     AS $$
S:4373   if not public.has_permission('orders.approve') then
S:4374     raise exception 'forbidden_admin_only' using errcode = '42501';
S:4377   if not found then raise exception 'order_not_found'; end if;
S:4379   if v_old in ('completed','cancelled') then raise exception 'not_cancellable'; end if;
S:4381   if exists (select 1 from public.order_vendor_groups g
S:4383     raise exception 'has_delivered_parts';
S:4385   if exists (select 1 from public.refund_requests rr
S:4387     raise exception 'has_open_returns';
S:4392   values (p_order_id, 'cancelled', auth.uid(), p_reason);
S:4402   if coalesce(v_order.wallet_paid_piastres, 0) > 0 then
S:4412   if v_card_paid > 0
S:4421         now(), 'card part of a cancelled order', auth.uid());
S:26380 REVOKE ALL ON FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) FROM PUBLIC;
S:26381 GRANT ALL ON FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) TO authenticated;
S:26382 GRANT ALL ON FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) TO service_role;
```

## public.fn_cancel_withdrawal — S:4430

```sql
S:4430 CREATE FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:4431     LANGUAGE plpgsql SECURITY DEFINER
S:4432     SET search_path TO 'public'
S:4433     AS $$
S:4438   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:4439   if v_w.vendor_id <> public.own_vendor_id() and not public.has_permission('withdrawals.manage') then
S:4440     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:4442   if v_w.status <> 'pending' then
S:4452   if not exists (select 1 from public.wallet_transactions
S:4457             'Withdrawal cancelled — hold restored', auth.uid());
S:26389 REVOKE ALL ON FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text) FROM PUBLIC;
S:26390 GRANT ALL ON FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text) TO authenticated;
S:26391 GRANT ALL ON FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text) TO service_role;
```

## public.fn_cart_add — S:4467

```sql
S:4467 CREATE FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer) RETURNS jsonb
S:4468     LANGUAGE plpgsql SECURITY DEFINER
S:4469     SET search_path TO 'public'
S:4470     AS $$
S:4473   if auth.uid() is null then
S:4474     raise exception 'not_authenticated' using errcode = '42501';
S:4476   if p_qty is null or p_qty < 1 or p_qty > 99 then
S:4477     raise exception 'bad_quantity' using errcode = '22023';
S:4481   if v_product is null then
S:4482     raise exception 'variant_unavailable' using errcode = 'P0002';
S:4484   if v_stock < 1 then
S:4485     raise exception 'out_of_stock' using errcode = 'P0002';
S:4488     where user_id = auth.uid() and variant_id = p_variant_id), 0) into v_prev;
S:4490   values (auth.uid(), p_variant_id, v_product, least(v_prev + p_qty, v_stock))
S:4494     where user_id = auth.uid() and variant_id = p_variant_id;
S:26398 REVOKE ALL ON FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer) FROM PUBLIC;
S:26399 GRANT ALL ON FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer) TO authenticated;
S:26400 GRANT ALL ON FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer) TO service_role;
```

## public.fn_cart_get — S:4506

```sql
S:4506 CREATE FUNCTION public.fn_cart_get() RETURNS jsonb
S:4507     LANGUAGE sql STABLE SECURITY DEFINER
S:4508     SET search_path TO 'public'
S:4509     AS $$
S:4545   where c.user_id = auth.uid()
S:26407 REVOKE ALL ON FUNCTION public.fn_cart_get() FROM PUBLIC;
S:26408 GRANT ALL ON FUNCTION public.fn_cart_get() TO authenticated;
S:26409 GRANT ALL ON FUNCTION public.fn_cart_get() TO service_role;
```

## public.fn_cart_merge — S:4553

```sql
S:4553 CREATE FUNCTION public.fn_cart_merge(p_lines jsonb) RETURNS jsonb
S:4554     LANGUAGE plpgsql SECURITY DEFINER
S:4555     SET search_path TO 'public'
S:4556     AS $$
S:4560   if auth.uid() is null then
S:4561     raise exception 'not_authenticated' using errcode = '42501';
S:4566     if v_variant is null or v_qty < 1 or v_qty > 99 then continue; end if;
S:4573     if v_product is null or v_stock < 1 then
S:4578       where user_id = auth.uid() and variant_id = v_variant), 0) into v_existing;
S:4580     if v_existing > 0 then
S:4583         where user_id = auth.uid() and variant_id = v_variant;
S:4586       values (auth.uid(), v_variant, v_product, v_local);
S:4588     if greatest(v_existing, v_qty) > v_stock then
S:26416 REVOKE ALL ON FUNCTION public.fn_cart_merge(p_lines jsonb) FROM PUBLIC;
S:26417 GRANT ALL ON FUNCTION public.fn_cart_merge(p_lines jsonb) TO authenticated;
S:26418 GRANT ALL ON FUNCTION public.fn_cart_merge(p_lines jsonb) TO service_role;
```

## public.fn_cart_remove — S:4600

```sql
S:4600 CREATE FUNCTION public.fn_cart_remove(p_variant_id uuid) RETURNS void
S:4601     LANGUAGE sql SECURITY DEFINER
S:4602     SET search_path TO 'public'
S:4603     AS $$
S:4605   where user_id = auth.uid() and variant_id = p_variant_id;
S:26425 REVOKE ALL ON FUNCTION public.fn_cart_remove(p_variant_id uuid) FROM PUBLIC;
S:26426 GRANT ALL ON FUNCTION public.fn_cart_remove(p_variant_id uuid) TO authenticated;
S:26427 GRANT ALL ON FUNCTION public.fn_cart_remove(p_variant_id uuid) TO service_role;
```

## public.fn_cart_resolve — S:4613

```sql
S:4613 CREATE FUNCTION public.fn_cart_resolve(p_variant_id uuid) RETURNS TABLE(ov_variant_id uuid, ov_product_id uuid, ov_stock integer)
S:4614     LANGUAGE sql STABLE SECURITY DEFINER
S:4615     SET search_path TO 'public'
S:4616     AS $$
S:26434 REVOKE ALL ON FUNCTION public.fn_cart_resolve(p_variant_id uuid) FROM PUBLIC;
S:26435 GRANT ALL ON FUNCTION public.fn_cart_resolve(p_variant_id uuid) TO service_role;
```

## public.fn_cart_set_qty — S:4628

```sql
S:4628 CREATE FUNCTION public.fn_cart_set_qty(p_variant_id uuid, p_qty integer) RETURNS jsonb
S:4629     LANGUAGE plpgsql SECURITY DEFINER
S:4630     SET search_path TO 'public'
S:4631     AS $$
S:4634   if auth.uid() is null then
S:4635     raise exception 'not_authenticated' using errcode = '42501';
S:4638   if v_stock is null or p_qty is null or p_qty < 1 then
S:4639     delete from public.cart_items where user_id = auth.uid() and variant_id = p_variant_id;
S:4644     where user_id = auth.uid() and variant_id = p_variant_id;
S:26442 REVOKE ALL ON FUNCTION public.fn_cart_set_qty(p_variant_id uuid, p_qty integer) FROM PUBLIC;
S:26443 GRANT ALL ON FUNCTION public.fn_cart_set_qty(p_variant_id uuid, p_qty integer) TO authenticated;
S:26444 GRANT ALL ON FUNCTION public.fn_cart_set_qty(p_variant_id uuid, p_qty integer) TO service_role;
```

## public.fn_category_path — S:4653

```sql
S:4653 CREATE FUNCTION public.fn_category_path() RETURNS trigger
S:4654     LANGUAGE plpgsql
S:4655     AS $$
S:4656 declare parent record;
S:4658   if new.parent_id is null then
S:4663     if exists (select 1 from public.categories where id = new.parent_id and path like new.id::text || '/%') then
S:4664       raise exception 'category_parent_cycle: cannot nest a category under its own descendant';
S:4667     if parent.id is null then
S:4668       raise exception 'category_parent_not_found';
S:4670     if parent.depth >= 4 then
S:4671       raise exception 'category_depth_limit: categories nest at most 4 levels (L1-L3 browse + product type)';
S:26451 GRANT ALL ON FUNCTION public.fn_category_path() TO anon;
S:26452 GRANT ALL ON FUNCTION public.fn_category_path() TO authenticated;
S:26453 GRANT ALL ON FUNCTION public.fn_category_path() TO service_role;
```

## public.fn_category_repath_children — S:4685

```sql
S:4685 CREATE FUNCTION public.fn_category_repath_children() RETURNS trigger
S:4686     LANGUAGE plpgsql
S:4687     AS $$
S:4688 declare old_prefix text; new_prefix text;
S:4690   if new.parent_id is not distinct from old.parent_id then
S:26460 GRANT ALL ON FUNCTION public.fn_category_repath_children() TO anon;
S:26461 GRANT ALL ON FUNCTION public.fn_category_repath_children() TO authenticated;
S:26462 GRANT ALL ON FUNCTION public.fn_category_repath_children() TO service_role;
```

## public.fn_category_within — S:4710

```sql
S:4710 CREATE FUNCTION public.fn_category_within(p_leaf uuid, p_ref uuid) RETURNS boolean
S:4711     LANGUAGE sql STABLE SECURITY DEFINER
S:4712     SET search_path TO 'public'
S:4713     AS $$
S:26469 REVOKE ALL ON FUNCTION public.fn_category_within(p_leaf uuid, p_ref uuid) FROM PUBLIC;
S:26470 GRANT ALL ON FUNCTION public.fn_category_within(p_leaf uuid, p_ref uuid) TO anon;
S:26471 GRANT ALL ON FUNCTION public.fn_category_within(p_leaf uuid, p_ref uuid) TO authenticated;
S:26472 GRANT ALL ON FUNCTION public.fn_category_within(p_leaf uuid, p_ref uuid) TO service_role;
```

## public.fn_charge_pickup — S:4725

```sql
S:4725 CREATE FUNCTION public.fn_charge_pickup(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) RETURNS jsonb
S:4726     LANGUAGE plpgsql SECURITY DEFINER
S:4727     SET search_path TO 'public'
S:4728     AS $$
S:4730   if public.fn_is_test_order(p_order, p_group) then
S:26479 REVOKE ALL ON FUNCTION public.fn_charge_pickup(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) FROM PUBLIC;
S:26480 GRANT ALL ON FUNCTION public.fn_charge_pickup(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) TO service_role;
```

## public.fn_charge_pickup_core — S:4741

```sql
S:4741 CREATE FUNCTION public.fn_charge_pickup_core(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) RETURNS jsonb
S:4742     LANGUAGE plpgsql SECURITY DEFINER
S:4743     SET search_path TO 'public'
S:4744     AS $$
S:4764   values (p_vendor, p_order, p_group, p_refund, p_kind, v_mode, coalesce(p_units, 0), v_rate, v_amount, auth.uid())
S:4767   if v_charge is null then
S:4770   if v_amount = 0 then
S:26487 REVOKE ALL ON FUNCTION public.fn_charge_pickup_core(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) FROM PUBLIC;
S:26488 GRANT ALL ON FUNCTION public.fn_charge_pickup_core(p_kind text, p_vendor uuid, p_order uuid, p_group uuid, p_refund uuid, p_units integer) TO service_role;
```

## public.fn_claim_auth_email — S:4793

```sql
S:4793 CREATE FUNCTION public.fn_claim_auth_email(p_id text) RETURNS text
S:4794     LANGUAGE plpgsql SECURITY DEFINER
S:4795     SET search_path TO 'public'
S:4796     AS $$
S:4805   if claimed is not null then return 'claimed'; end if;
S:4806   if exists(select 1 from public.auth_email_deliveries where id=p_id and status='sent') then return 'sent'; end if;
S:26495 REVOKE ALL ON FUNCTION public.fn_claim_auth_email(p_id text) FROM PUBLIC;
S:26496 GRANT ALL ON FUNCTION public.fn_claim_auth_email(p_id text) TO service_role;
```

## public.fn_cleanup_ad_event_dedupe — S:4815

```sql
S:4815 CREATE FUNCTION public.fn_cleanup_ad_event_dedupe() RETURNS void
S:4816     LANGUAGE sql SECURITY DEFINER
S:4817     SET search_path TO 'public'
S:4818     AS $$
S:26503 REVOKE ALL ON FUNCTION public.fn_cleanup_ad_event_dedupe() FROM PUBLIC;
S:26504 GRANT ALL ON FUNCTION public.fn_cleanup_ad_event_dedupe() TO service_role;
```

## public.fn_cleanup_app_error_logs — S:4827

```sql
S:4827 CREATE FUNCTION public.fn_cleanup_app_error_logs() RETURNS void
S:4828     LANGUAGE sql SECURITY DEFINER
S:4829     SET search_path TO 'public'
S:4830     AS $$
S:26511 REVOKE ALL ON FUNCTION public.fn_cleanup_app_error_logs() FROM PUBLIC;
S:26512 GRANT ALL ON FUNCTION public.fn_cleanup_app_error_logs() TO service_role;
```

## public.fn_clone_product — S:4839

```sql
S:4839 CREATE FUNCTION public.fn_clone_product(p_product_id uuid) RETURNS jsonb
S:4840     LANGUAGE plpgsql SECURITY DEFINER
S:4841     SET search_path TO 'public'
S:4842     AS $$
S:4846   v_user    uuid := auth.uid();
S:4856   if v_user is null then
S:4857     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:4860   if v_src.id is null then
S:4861     raise exception 'product not found';
S:4864   -- only its own. Without the public.has_permission('products.edit') branch the admin button always failed.
S:4865   if not public.has_permission('products.edit')
S:4867     raise exception 'not allowed: not your product' using errcode = '42501';
S:4869   if coalesce((public.fn_vendor_config() ->> 'allow_clone'), 'true') <> 'true' then
S:4870     raise exception 'cloning is disabled';
S:26519 REVOKE ALL ON FUNCTION public.fn_clone_product(p_product_id uuid) FROM PUBLIC;
S:26520 GRANT ALL ON FUNCTION public.fn_clone_product(p_product_id uuid) TO authenticated;
S:26521 GRANT ALL ON FUNCTION public.fn_clone_product(p_product_id uuid) TO service_role;
```

## public.fn_collect_packaging_balances — S:4941

```sql
S:4941 CREATE FUNCTION public.fn_collect_packaging_balances(p_vendor uuid, p_order uuid, p_group uuid) RETURNS integer
S:4942     LANGUAGE plpgsql SECURITY DEFINER
S:4943     SET search_path TO 'public'
S:4944     AS $$
S:26528 REVOKE ALL ON FUNCTION public.fn_collect_packaging_balances(p_vendor uuid, p_order uuid, p_group uuid) FROM PUBLIC;
S:26529 GRANT ALL ON FUNCTION public.fn_collect_packaging_balances(p_vendor uuid, p_order uuid, p_group uuid) TO service_role;
```

## public.fn_confirm_ad_payment — S:4984

```sql
S:4984 CREATE FUNCTION public.fn_confirm_ad_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text DEFAULT 'live'::text) RETURNS jsonb
S:4985     LANGUAGE plpgsql SECURITY DEFINER
S:4986     SET search_path TO 'public'
S:4987     AS $$
S:4991   if not found then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
S:4992   if v_order.payment_mode is distinct from coalesce(p_mode, 'live') then return jsonb_build_object('ok', false, 'reason', 'mode_mismatch'); end if;
S:4993   if exists (select 1 from public.ad_order_payments where provider = 'kashier' and provider_ref = v_ref) then
S:4996   if p_status = 'failed' then
S:5001   if v_order.status <> 'pending_payment' then
S:5006   if p_amount_piastres is distinct from v_order.amount_piastres then
S:26536 REVOKE ALL ON FUNCTION public.fn_confirm_ad_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) FROM PUBLIC;
S:26537 GRANT ALL ON FUNCTION public.fn_confirm_ad_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) TO service_role;
```

## public.fn_confirm_packaging_payment — S:5028

```sql
S:5028 CREATE FUNCTION public.fn_confirm_packaging_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text DEFAULT 'live'::text) RETURNS jsonb
S:5029     LANGUAGE sql SECURITY DEFINER
S:5030     SET search_path TO 'public'
S:5031     AS $$
S:26544 REVOKE ALL ON FUNCTION public.fn_confirm_packaging_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) FROM PUBLIC;
S:26545 GRANT ALL ON FUNCTION public.fn_confirm_packaging_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) TO service_role;
```

## public.fn_confirm_payment — S:5041

```sql
S:5041 CREATE FUNCTION public.fn_confirm_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text DEFAULT 'live'::text) RETURNS jsonb
S:5042     LANGUAGE plpgsql SECURITY DEFINER
S:5043     SET search_path TO 'public'
S:5044     AS $$
S:5054   if not found then
S:5057   if coalesce(p_mode, 'live') <> v_order.payment_mode then
S:5066   if v_paid then
S:5070   if p_status = 'failed' and v_order.payment_status = 'paid' then
S:5077   if p_status = 'succeeded' and (v_order.status = 'cancelled'
S:5084     if v_order.status = 'cancelled' and v_order.payment_status in ('unpaid', 'cod_pending') then
S:5087     if v_late > 0 then
S:5102   if p_amount_piastres is not null and p_amount_piastres <> v_due then
S:5111   if p_status not in ('succeeded', 'failed') then
S:5120   if p_status = 'succeeded' then
S:26552 REVOKE ALL ON FUNCTION public.fn_confirm_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) FROM PUBLIC;
S:26553 GRANT ALL ON FUNCTION public.fn_confirm_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) TO service_role;
```

## public.fn_confirm_service_payment — S:5155

```sql
S:5155 CREATE FUNCTION public.fn_confirm_service_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text DEFAULT 'live'::text) RETURNS jsonb
S:5156     LANGUAGE plpgsql SECURITY DEFINER
S:5157     SET search_path TO 'public'
S:5158     AS $$
S:5162   if not found then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
S:5163   if v_order.payment_mode is distinct from coalesce(p_mode, 'live') then return jsonb_build_object('ok', false, 'reason', 'mode_mismatch'); end if;
S:5164   if exists (select 1 from public.service_order_payments where provider = 'kashier' and provider_ref = v_ref) then
S:5167   if p_status = 'failed' then
S:5172   if v_order.status <> 'pending_payment' then
S:5177   if p_amount_piastres is distinct from v_order.amount_piastres then
S:26560 REVOKE ALL ON FUNCTION public.fn_confirm_service_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) FROM PUBLIC;
S:26561 GRANT ALL ON FUNCTION public.fn_confirm_service_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text) TO service_role;
```

## public.fn_create_order — S:5197

```sql
S:5197 CREATE FUNCTION public.fn_create_order(p_payload jsonb) RETURNS jsonb
S:5198     LANGUAGE plpgsql SECURITY DEFINER
S:5199     SET search_path TO 'public'
S:5200     AS $_$
S:5202   v_uid uuid := auth.uid();
S:5262   if v_uid is null then
S:5267   if v_attempt is not null then
S:5269     if found and v_existing.user_id is distinct from v_uid then
S:5272     if found then
S:5281   if v_exchange is not null and not exists (
S:5287   if v_exchange is null then
S:5291   if v_method not in ('kashier', 'cod', 'wallet') then
S:5297   if v_profile.email is null or v_profile.email = '' then
S:5302   if coalesce(trim(v_addr->>'full_name'), '') = ''
S:5308   if (v_addr->>'phone_primary') = (v_addr->>'phone_alternate') then
S:5311   if (v_addr->>'phone_primary') !~ '^\+201(0|1|2|5)[0-9]{8}$'
S:5322   if not found or not v_area.is_active or not v_area.gov_active then
S:5328   if coalesce(current_setting('etsawaa.exchange_free_shipping', true), '') = 'on' then
S:5355     if r.p_deleted is not null or r.p_status <> 'approved'
S:5365     if r.stock < r.qty then
S:5373     if r.sale_price_piastres is not null
S:5386     if found and v_event_percent > 0 then
S:5412   if jsonb_array_length(v_rows) = 0 then
S:5415   if v_unavailable <> '' then
S:5425     if x.is_vendor_mode then v_vendor_mode := true; end if;
S:5430   if v_coupon_code is not null then
S:5447     if not coalesce((v_coupon->>'ok')::boolean, false) then
S:5451     if (v_coupon->>'type') = 'commission_percent' then
S:5460     if v_coupon_row.type = 'commission_percent'
S:5467         if v_pair.id is not null and v_pair.status = 'active' and v_pair.stackable
S:5470           if coalesce((v_pair_res->>'ok')::boolean, false) then
S:5472             if coalesce((v_pair_res->>'free_shipping')::boolean, false) then v_free_shipping := true; end if;
S:5481       if public.c_scope_ok(v_coupon_row, r.ln)
S:5488     if v_free_shipping then v_shipping := 0; end if;
S:5495   if v_discount > 0 and v_eligible_subtotal > 0 then
S:5508         if v_is_eligible and v_eligible_subtotal > 0 then
S:5509           if v_i = v_last_eligible then
S:5531   if v_coupon_row.type = 'commission_percent' and v_cd_discount > 0 then
S:5565         if coalesce(v_commission_bps, 0) = 0 then
S:5591   if p_payload ? 'wallet_piastres' then
S:5594   if v_method = 'wallet' then
S:5597   if v_wallet_request > 0 and v_total > 0 then
S:5608   if v_method = 'wallet' and not v_wallet_full then
S:5612   if v_wallet_full then
S:5617   if v_method = 'cod' then
S:5618     if v_vendor_mode then
S:5621     if coalesce((select (s.value->>'cod_enabled')::boolean from public.settings s where s.key = 'payments'), true) = false then
S:5624     if v_total - v_wallet_paid > v_cod_cap then
S:5755   if v_coupon_row.id is not null then
S:5761   if v_exchange is null then
S:5766   if v_wallet_paid > 0 then
S:5769     if not coalesce((v_wallet_res->>'ok')::boolean, false) then
S:5770       raise exception 'wallet_spend_failed:%', coalesce(v_wallet_res->>'reason', 'unknown');
S:26568 REVOKE ALL ON FUNCTION public.fn_create_order(p_payload jsonb) FROM PUBLIC;
S:26569 GRANT ALL ON FUNCTION public.fn_create_order(p_payload jsonb) TO authenticated;
S:26570 GRANT ALL ON FUNCTION public.fn_create_order(p_payload jsonb) TO service_role;
```

## public.fn_customer_wallet_apply_tx — S:5792

```sql
S:5792 CREATE FUNCTION public.fn_customer_wallet_apply_tx() RETURNS trigger
S:5793     LANGUAGE plpgsql SECURITY DEFINER
S:5794     SET search_path TO 'public'
S:5795     AS $$
S:5799   if new.bucket = 'gift' then
S:26577 GRANT ALL ON FUNCTION public.fn_customer_wallet_apply_tx() TO anon;
S:26578 GRANT ALL ON FUNCTION public.fn_customer_wallet_apply_tx() TO authenticated;
S:26579 GRANT ALL ON FUNCTION public.fn_customer_wallet_apply_tx() TO service_role;
```

## public.fn_effective_commission — S:5816

```sql
S:5816 CREATE FUNCTION public.fn_effective_commission(p_category uuid) RETURNS numeric
S:5817     LANGUAGE sql STABLE SECURITY DEFINER
S:5818     SET search_path TO 'public'
S:5819     AS $$
S:26586 REVOKE ALL ON FUNCTION public.fn_effective_commission(p_category uuid) FROM PUBLIC;
S:26587 GRANT ALL ON FUNCTION public.fn_effective_commission(p_category uuid) TO authenticated;
S:26588 GRANT ALL ON FUNCTION public.fn_effective_commission(p_category uuid) TO service_role;
```

## public.fn_enqueue_auth_email — S:5837

```sql
S:5837 CREATE FUNCTION public.fn_enqueue_auth_email(p_id text, p_payload text, p_expires_at timestamp with time zone) RETURNS void
S:5838     LANGUAGE plpgsql SECURITY DEFINER
S:5839     SET search_path TO 'public'
S:5840     AS $_$
S:5842   if p_id !~ '^[0-9a-f]{64}$' or length(p_payload)>40000 or p_expires_at<=now() or p_expires_at>now()+interval '1 day' then raise exception 'invalid job'; end if;
S:26595 REVOKE ALL ON FUNCTION public.fn_enqueue_auth_email(p_id text, p_payload text, p_expires_at timestamp with time zone) FROM PUBLIC;
S:26596 GRANT ALL ON FUNCTION public.fn_enqueue_auth_email(p_id text, p_payload text, p_expires_at timestamp with time zone) TO service_role;
```

## public.fn_evaluate_all_achievements — S:5851

```sql
S:5851 CREATE FUNCTION public.fn_evaluate_all_achievements() RETURNS jsonb
S:5852     LANGUAGE plpgsql SECURITY DEFINER
S:5853     SET search_path TO 'public'
S:5854     AS $$
S:5861     if coalesce((v_res->>'promoted')::boolean, false) then v_promoted := v_promoted + 1; end if;
S:26603 REVOKE ALL ON FUNCTION public.fn_evaluate_all_achievements() FROM PUBLIC;
S:26604 GRANT ALL ON FUNCTION public.fn_evaluate_all_achievements() TO service_role;
```

## public.fn_evaluate_vendor_achievements — S:5872

```sql
S:5872 CREATE FUNCTION public.fn_evaluate_vendor_achievements(p_vendor uuid) RETURNS jsonb
S:5873     LANGUAGE plpgsql SECURITY DEFINER
S:5874     SET search_path TO 'public'
S:5875     AS $$
S:5884   if not found or v.status <> 'active' then
S:5898   if v_badges > 0 then
S:5911   if v_target is not null then
S:26611 REVOKE ALL ON FUNCTION public.fn_evaluate_vendor_achievements(p_vendor uuid) FROM PUBLIC;
S:26612 GRANT ALL ON FUNCTION public.fn_evaluate_vendor_achievements(p_vendor uuid) TO service_role;
```

## public.fn_event_set_vendor — S:5941

```sql
S:5941 CREATE FUNCTION public.fn_event_set_vendor(p_event_id uuid, p_vendor_id uuid, p_status text, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:5942     LANGUAGE plpgsql SECURITY DEFINER
S:5943     SET search_path TO 'public'
S:5944     AS $$
S:5946   if not public.has_permission('events.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:5947   if p_status not in ('auto','accepted','refused') then
S:5950   if p_status = 'refused' and (p_reason is null or length(trim(p_reason)) < 3) then
S:5953   if not exists (select 1 from public.events where id = p_event_id) then
S:26619 REVOKE ALL ON FUNCTION public.fn_event_set_vendor(p_event_id uuid, p_vendor_id uuid, p_status text, p_reason text) FROM PUBLIC;
S:26620 GRANT ALL ON FUNCTION public.fn_event_set_vendor(p_event_id uuid, p_vendor_id uuid, p_status text, p_reason text) TO authenticated;
S:26621 GRANT ALL ON FUNCTION public.fn_event_set_vendor(p_event_id uuid, p_vendor_id uuid, p_status text, p_reason text) TO service_role;
```

## public.fn_exchange_choose_cod — S:5969

```sql
S:5969 CREATE FUNCTION public.fn_exchange_choose_cod(p_order_id uuid) RETURNS jsonb
S:5970     LANGUAGE plpgsql SECURITY DEFINER
S:5971     SET search_path TO 'public'
S:5972     AS $$
S:5979   select * into v_order from public.orders where id = p_order_id and user_id = auth.uid() for update;
S:5980   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:5981   if v_order.exchange_request_id is null then return jsonb_build_object('ok', false, 'reason', 'not_exchange'); end if;
S:5982   if v_order.payment_method = 'cod' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
S:5983   if v_order.payment_status <> 'unpaid' or v_order.status not in ('pending_payment', 'on_hold') then
S:5987   if not (coalesce(v_settings->'exchange_pay_methods', '["kashier","cod"]'::jsonb) ? 'cod') then
S:5990   if coalesce((select (s.value->>'cod_enabled')::boolean from public.settings s where s.key = 'payments'), true) = false then
S:5993   if exists (select 1 from public.order_vendor_groups g where g.order_id = v_order.id and g.shipping_mode = 'vendor') then
S:6000   if v_due > coalesce(v_cap, 500000) then
S:6010           'exchange_difference_cod', auth.uid());
S:26628 REVOKE ALL ON FUNCTION public.fn_exchange_choose_cod(p_order_id uuid) FROM PUBLIC;
S:26629 GRANT ALL ON FUNCTION public.fn_exchange_choose_cod(p_order_id uuid) TO authenticated;
S:26630 GRANT ALL ON FUNCTION public.fn_exchange_choose_cod(p_order_id uuid) TO service_role;
```

## public.fn_exchange_options — S:6019

```sql
S:6019 CREATE FUNCTION public.fn_exchange_options(p_query text DEFAULT NULL::text, p_product_ids uuid[] DEFAULT NULL::uuid[]) RETURNS jsonb
S:6020     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:6021     SET search_path TO 'public'
S:6022     AS $$
S:6025   if auth.uid() is null then return '[]'::jsonb; end if;
S:6026   if v_q is null and coalesce(array_length(p_product_ids, 1), 0) = 0 then return '[]'::jsonb; end if;
S:26637 REVOKE ALL ON FUNCTION public.fn_exchange_options(p_query text, p_product_ids uuid[]) FROM PUBLIC;
S:26638 GRANT ALL ON FUNCTION public.fn_exchange_options(p_query text, p_product_ids uuid[]) TO authenticated;
S:26639 GRANT ALL ON FUNCTION public.fn_exchange_options(p_query text, p_product_ids uuid[]) TO service_role;
```

## public.fn_exchange_pay_wallet — S:6052

```sql
S:6052 CREATE FUNCTION public.fn_exchange_pay_wallet(p_order_id uuid) RETURNS jsonb
S:6053     LANGUAGE plpgsql SECURITY DEFINER
S:6054     SET search_path TO 'public'
S:6055     AS $$
S:6057   v_uid uuid := auth.uid();
S:6063   if v_uid is null then
S:6067   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:6068   if v_order.exchange_request_id is null then
S:6072   if v_order.payment_status = 'paid' or v_due <= 0 then
S:6075   if v_order.status not in ('pending_payment', 'processing', 'on_hold')
S:6079   if v_order.payment_mode = 'test' then
S:6082   if exists (select 1 from public.order_vendor_groups g
S:6088   if not coalesce((v_res->>'ok')::boolean, false) then
S:26646 REVOKE ALL ON FUNCTION public.fn_exchange_pay_wallet(p_order_id uuid) FROM PUBLIC;
S:26647 GRANT ALL ON FUNCTION public.fn_exchange_pay_wallet(p_order_id uuid) TO authenticated;
S:26648 GRANT ALL ON FUNCTION public.fn_exchange_pay_wallet(p_order_id uuid) TO service_role;
```

## public.fn_expire_grace — S:6111

```sql
S:6111 CREATE FUNCTION public.fn_expire_grace() RETURNS integer
S:6112     LANGUAGE plpgsql SECURITY DEFINER
S:6113     SET search_path TO 'public'
S:6114     AS $$
S:6120   if auth.uid() is not null and not public.is_admin() then
S:6121     raise exception 'forbidden_admin_only' using errcode = '42501';
S:26655 REVOKE ALL ON FUNCTION public.fn_expire_grace() FROM PUBLIC;
S:26656 GRANT ALL ON FUNCTION public.fn_expire_grace() TO service_role;
```

## public.fn_generate_variants — S:6159

```sql
S:6159 CREATE FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb DEFAULT NULL::jsonb) RETURNS jsonb
S:6160     LANGUAGE plpgsql SECURITY DEFINER
S:6161     SET search_path TO 'public'
S:6162     AS $$
S:6164   v_user        uuid := auth.uid();
S:6184   if v_user is null then
S:6185     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:6188   if v_vendor_id is null then
S:6189     raise exception 'product not found';
S:6191   if not exists (select 1 from public.vendors where id = v_vendor_id and owner_id = v_user) then
S:6192     raise exception 'not allowed: not your product' using errcode = '42501';
S:6194   if v_status not in ('draft', 'rejected') then
S:6195     raise exception 'variants are locked for products in status %', v_status;
S:6197   if v_sale is not null and v_price is not null and v_sale >= v_price then
S:6198     raise exception 'sale price must be lower than the price';
S:6202   if jsonb_typeof(p_axes) <> 'array' then
S:6203     raise exception 'axes must be an array';
S:6208     if v_attr.id is null then
S:6209       raise exception 'attribute % is not a variant axis of the template', v_axis ->> 'attribute_id';
S:6211     if not public.fn_attr_in_template(
S:6215       raise exception 'attribute % is not linked to this category', v_attr.code;
S:6218       if not exists (
S:6222         raise exception 'option % is not an option of attribute %', v_opt, v_attr.code;
S:6225     if jsonb_array_length(v_axis -> 'option_ids') = 0 then
S:6226       raise exception 'axis % has no selected options', v_attr.code;
S:6246   if jsonb_array_length(p_axes) = 0 then
S:6248     if not exists (select 1 from public.variants where product_id = p_product_id and option_key = '') then
S:6266       if v_exists = 'new' then
S:6275       elsif v_exists = 'tombstone' then
S:26663 REVOKE ALL ON FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb) FROM PUBLIC;
S:26664 GRANT ALL ON FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb) TO authenticated;
S:26665 GRANT ALL ON FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb) TO service_role;
```

## public.fn_geo_touch — S:6304

```sql
S:6304 CREATE FUNCTION public.fn_geo_touch() RETURNS trigger
S:6305     LANGUAGE plpgsql
S:6306     AS $$
S:6307 begin
S:26672 REVOKE ALL ON FUNCTION public.fn_geo_touch() FROM PUBLIC;
S:26673 GRANT ALL ON FUNCTION public.fn_geo_touch() TO authenticated;
S:26674 GRANT ALL ON FUNCTION public.fn_geo_touch() TO service_role;
```

## public.fn_goal_progress — S:6318

```sql
S:6318 CREATE FUNCTION public.fn_goal_progress(p_vendor uuid, p_goal_type text, p_min_rating numeric) RETURNS integer
S:6319     LANGUAGE sql STABLE SECURITY DEFINER
S:6320     SET search_path TO 'public'
S:6321     AS $$
S:26681 REVOKE ALL ON FUNCTION public.fn_goal_progress(p_vendor uuid, p_goal_type text, p_min_rating numeric) FROM PUBLIC;
S:26682 GRANT ALL ON FUNCTION public.fn_goal_progress(p_vendor uuid, p_goal_type text, p_min_rating numeric) TO authenticated;
S:26683 GRANT ALL ON FUNCTION public.fn_goal_progress(p_vendor uuid, p_goal_type text, p_min_rating numeric) TO service_role;
```

## public.fn_goal_required — S:6343

```sql
S:6343 CREATE FUNCTION public.fn_goal_required(p_goal_type text, p_target integer, p_unit text) RETURNS integer
S:6344     LANGUAGE sql IMMUTABLE
S:6345     SET search_path TO 'public'
S:6346     AS $$
S:26690 GRANT ALL ON FUNCTION public.fn_goal_required(p_goal_type text, p_target integer, p_unit text) TO anon;
S:26691 GRANT ALL ON FUNCTION public.fn_goal_required(p_goal_type text, p_target integer, p_unit text) TO authenticated;
S:26692 GRANT ALL ON FUNCTION public.fn_goal_required(p_goal_type text, p_target integer, p_unit text) TO service_role;
```

## public.fn_goals_met — S:6357

```sql
S:6357 CREATE FUNCTION public.fn_goals_met(p_vendor uuid, p_level uuid, p_badge uuid) RETURNS boolean
S:6358     LANGUAGE sql STABLE SECURITY DEFINER
S:6359     SET search_path TO 'public'
S:6360     AS $$
S:26699 REVOKE ALL ON FUNCTION public.fn_goals_met(p_vendor uuid, p_level uuid, p_badge uuid) FROM PUBLIC;
S:26700 GRANT ALL ON FUNCTION public.fn_goals_met(p_vendor uuid, p_level uuid, p_badge uuid) TO authenticated;
S:26701 GRANT ALL ON FUNCTION public.fn_goals_met(p_vendor uuid, p_level uuid, p_badge uuid) TO service_role;
```

## public.fn_grace_interval — S:6374

```sql
S:6374 CREATE FUNCTION public.fn_grace_interval(p_cfg jsonb) RETURNS interval
S:6375     LANGUAGE sql IMMUTABLE
S:6376     AS $$
S:6377   select case coalesce(p_cfg ->> 'grace_unit', 'days')
S:26708 GRANT ALL ON FUNCTION public.fn_grace_interval(p_cfg jsonb) TO anon;
S:26709 GRANT ALL ON FUNCTION public.fn_grace_interval(p_cfg jsonb) TO authenticated;
S:26710 GRANT ALL ON FUNCTION public.fn_grace_interval(p_cfg jsonb) TO service_role;
```

## public.fn_grant_level_rewards — S:6388

```sql
S:6388 CREATE FUNCTION public.fn_grant_level_rewards(p_vendor uuid, p_level uuid) RETURNS integer
S:6389     LANGUAGE plpgsql SECURITY DEFINER
S:6390     SET search_path TO 'public'
S:6391     AS $$
S:26717 REVOKE ALL ON FUNCTION public.fn_grant_level_rewards(p_vendor uuid, p_level uuid) FROM PUBLIC;
S:26718 GRANT ALL ON FUNCTION public.fn_grant_level_rewards(p_vendor uuid, p_level uuid) TO service_role;
```

## public.fn_guard_store_settings — S:6417

```sql
S:6417 CREATE FUNCTION public.fn_guard_store_settings() RETURNS trigger
S:6418     LANGUAGE plpgsql
S:6419     AS $$
S:6420 declare
S:6424   if current_user <> 'authenticated' or public.has_permission('vendors.edit') or old.status <> 'active' then
S:6428     if public.fn_norm_change(to_jsonb(old) -> f) is distinct from public.fn_norm_change(to_jsonb(new) -> f) then
S:6429       raise exception 'store_change_requires_review' using errcode = '42501';
S:26725 GRANT ALL ON FUNCTION public.fn_guard_store_settings() TO anon;
S:26726 GRANT ALL ON FUNCTION public.fn_guard_store_settings() TO authenticated;
S:26727 GRANT ALL ON FUNCTION public.fn_guard_store_settings() TO service_role;
```

## public.fn_hide_vendor_listings — S:6440

```sql
S:6440 CREATE FUNCTION public.fn_hide_vendor_listings(p_vendor_id uuid, p_hide boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:6441     LANGUAGE plpgsql SECURITY DEFINER
S:6442     SET search_path TO 'public'
S:6443     AS $$
S:6446   if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:6448   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:6449   if p_hide and (p_reason is null or length(trim(p_reason)) < 3) then
S:26734 REVOKE ALL ON FUNCTION public.fn_hide_vendor_listings(p_vendor_id uuid, p_hide boolean, p_reason text) FROM PUBLIC;
S:26735 GRANT ALL ON FUNCTION public.fn_hide_vendor_listings(p_vendor_id uuid, p_hide boolean, p_reason text) TO authenticated;
S:26736 GRANT ALL ON FUNCTION public.fn_hide_vendor_listings(p_vendor_id uuid, p_hide boolean, p_reason text) TO service_role;
```

## public.fn_is_test_order — S:6468

```sql
S:6468 CREATE FUNCTION public.fn_is_test_order(p_order uuid, p_group uuid DEFAULT NULL::uuid) RETURNS boolean
S:6469     LANGUAGE sql STABLE SECURITY DEFINER
S:6470     SET search_path TO 'public'
S:6471     AS $$
S:26743 REVOKE ALL ON FUNCTION public.fn_is_test_order(p_order uuid, p_group uuid) FROM PUBLIC;
S:26744 GRANT ALL ON FUNCTION public.fn_is_test_order(p_order uuid, p_group uuid) TO service_role;
```

## public.fn_legal_current_version — S:6485

```sql
S:6485 CREATE FUNCTION public.fn_legal_current_version(p_kind text) RETURNS text
S:6486     LANGUAGE sql STABLE SECURITY DEFINER
S:6487     SET search_path TO 'public'
S:6488     AS $$
S:26751 GRANT ALL ON FUNCTION public.fn_legal_current_version(p_kind text) TO anon;
S:26752 GRANT ALL ON FUNCTION public.fn_legal_current_version(p_kind text) TO authenticated;
S:26753 GRANT ALL ON FUNCTION public.fn_legal_current_version(p_kind text) TO service_role;
```

## public.fn_legal_plain — S:6497

```sql
S:6497 CREATE FUNCTION public.fn_legal_plain(p_kind text, p_lang text) RETURNS text
S:6498     LANGUAGE sql STABLE SECURITY DEFINER
S:6499     SET search_path TO 'public'
S:6500     AS $$
S:26760 GRANT ALL ON FUNCTION public.fn_legal_plain(p_kind text, p_lang text) TO anon;
S:26761 GRANT ALL ON FUNCTION public.fn_legal_plain(p_kind text, p_lang text) TO authenticated;
S:26762 GRANT ALL ON FUNCTION public.fn_legal_plain(p_kind text, p_lang text) TO service_role;
```

## public.fn_legal_status — S:6519

```sql
S:6519 CREATE FUNCTION public.fn_legal_status() RETURNS jsonb
S:6520     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:6521     SET search_path TO 'public'
S:6522     AS $$
S:6524   v_uid uuid := auth.uid();
S:6529   if v_uid is null then return null; end if;
S:26769 REVOKE ALL ON FUNCTION public.fn_legal_status() FROM PUBLIC;
S:26770 GRANT ALL ON FUNCTION public.fn_legal_status() TO authenticated;
S:26771 GRANT ALL ON FUNCTION public.fn_legal_status() TO service_role;
```

## public.fn_log_document — S:6550

```sql
S:6550 CREATE FUNCTION public.fn_log_document(p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer) RETURNS jsonb
S:6551     LANGUAGE plpgsql SECURITY DEFINER
S:6552     SET search_path TO 'public'
S:6553     AS $$
S:6555   v_uid uuid := auth.uid();
S:6556   v_vendor_id uuid := public.own_vendor_id();
S:6558   if v_uid is null then
S:6561   if not exists (select 1 from public.orders where id = p_order_id) then
S:6564   if public.has_permission('orders.view') then
S:6566   elsif v_vendor_id is not null and p_vendor_id = v_vendor_id
S:6572     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:26778 REVOKE ALL ON FUNCTION public.fn_log_document(p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer) FROM PUBLIC;
S:26779 GRANT ALL ON FUNCTION public.fn_log_document(p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer) TO authenticated;
S:26780 GRANT ALL ON FUNCTION public.fn_log_document(p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer) TO service_role;
```

## public.fn_media_cleanup_candidates — S:6585

```sql
S:6585 CREATE FUNCTION public.fn_media_cleanup_candidates(p_days integer DEFAULT 30, p_limit integer DEFAULT 500) RETURNS TABLE(bucket_id text, name text, size_bytes bigint, media_file_id uuid, created_at timestamp with time zone)
S:6586     LANGUAGE plpgsql SECURITY DEFINER
S:6587     SET search_path TO 'public', 'storage'
S:6588     AS $$
S:26787 REVOKE ALL ON FUNCTION public.fn_media_cleanup_candidates(p_days integer, p_limit integer) FROM PUBLIC;
S:26788 GRANT ALL ON FUNCTION public.fn_media_cleanup_candidates(p_days integer, p_limit integer) TO service_role;
```

## public.fn_media_folder_depth — S:6609

```sql
S:6609 CREATE FUNCTION public.fn_media_folder_depth() RETURNS trigger
S:6610     LANGUAGE plpgsql
S:6611     AS $$
S:6612 declare parent_depth int;
S:6614   if new.parent_id is null then
S:6618     if parent_depth is null then
S:6619       raise exception 'parent folder not found';
S:6622     if new.depth > 3 then
S:6623       raise exception 'folder_depth_limit: folders nest at most 3 levels';
S:6625     if new.owner_id is distinct from (select owner_id from public.media_folders where id = new.parent_id) then
S:6626       raise exception 'folder_parent_owner_mismatch';
S:26795 GRANT ALL ON FUNCTION public.fn_media_folder_depth() TO anon;
S:26796 GRANT ALL ON FUNCTION public.fn_media_folder_depth() TO authenticated;
S:26797 GRANT ALL ON FUNCTION public.fn_media_folder_depth() TO service_role;
```

## public.fn_media_referenced_paths — S:6638

```sql
S:6638 CREATE FUNCTION public.fn_media_referenced_paths() RETURNS TABLE(path text)
S:6639     LANGUAGE plpgsql SECURITY DEFINER
S:6640     SET search_path TO 'public'
S:6641     AS $_$
S:6660   if array_length(parts, 1) is null then return; end if;
S:26804 REVOKE ALL ON FUNCTION public.fn_media_referenced_paths() FROM PUBLIC;
S:26805 GRANT ALL ON FUNCTION public.fn_media_referenced_paths() TO service_role;
```

## public.fn_media_usage — S:6670

```sql
S:6670 CREATE FUNCTION public.fn_media_usage(p_path text) RETURNS TABLE(ref_type text, ref_label text)
S:6671     LANGUAGE sql SECURITY DEFINER
S:6672     SET search_path TO 'public'
S:6673     AS $$
S:26812 REVOKE ALL ON FUNCTION public.fn_media_usage(p_path text) FROM PUBLIC;
S:26813 GRANT ALL ON FUNCTION public.fn_media_usage(p_path text) TO service_role;
```

## public.fn_messaging_secret — S:6713

```sql
S:6713 CREATE FUNCTION public.fn_messaging_secret(p_name text) RETURNS text
S:6714     LANGUAGE sql STABLE SECURITY DEFINER
S:6715     SET search_path TO 'public'
S:6716     AS $$
S:26820 REVOKE ALL ON FUNCTION public.fn_messaging_secret(p_name text) FROM PUBLIC;
S:26821 GRANT ALL ON FUNCTION public.fn_messaging_secret(p_name text) TO service_role;
```

## public.fn_my_achievements — S:6725

```sql
S:6725 CREATE FUNCTION public.fn_my_achievements() RETURNS jsonb
S:6726     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:6727     SET search_path TO 'public'
S:6728     AS $$
S:6730   v_vendor uuid := public.own_vendor_id();
S:6735   if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
S:6739   if v_next.id is not null then
S:26828 REVOKE ALL ON FUNCTION public.fn_my_achievements() FROM PUBLIC;
S:26829 GRANT ALL ON FUNCTION public.fn_my_achievements() TO authenticated;
S:26830 GRANT ALL ON FUNCTION public.fn_my_achievements() TO service_role;
```

## public.fn_my_permissions — S:6769

```sql
S:6769 CREATE FUNCTION public.fn_my_permissions() RETURNS jsonb
S:6770     LANGUAGE sql STABLE SECURITY DEFINER
S:6771     SET search_path TO 'public'
S:6772     AS $$
S:6790     where p.id = auth.uid()), jsonb_build_object('role', null, 'permissions', '[]'::jsonb));
S:26837 REVOKE ALL ON FUNCTION public.fn_my_permissions() FROM PUBLIC;
S:26838 GRANT ALL ON FUNCTION public.fn_my_permissions() TO authenticated;
S:26839 GRANT ALL ON FUNCTION public.fn_my_permissions() TO service_role;
```

## public.fn_my_wallet — S:6798

```sql
S:6798 CREATE FUNCTION public.fn_my_wallet() RETURNS jsonb
S:6799     LANGUAGE plpgsql SECURITY DEFINER
S:6800     SET search_path TO 'public'
S:6801     AS $$
S:6802 declare v_uid uuid := auth.uid(); v_wallet public.customer_wallets%rowtype;
S:6804   if v_uid is null then
S:26846 REVOKE ALL ON FUNCTION public.fn_my_wallet() FROM PUBLIC;
S:26847 GRANT ALL ON FUNCTION public.fn_my_wallet() TO authenticated;
S:26848 GRANT ALL ON FUNCTION public.fn_my_wallet() TO service_role;
```

## public.fn_norm_change — S:6837

```sql
S:6837 CREATE FUNCTION public.fn_norm_change(j jsonb) RETURNS jsonb
S:6838     LANGUAGE sql IMMUTABLE
S:6839     AS $$
S:6840   select case
S:26855 GRANT ALL ON FUNCTION public.fn_norm_change(j jsonb) TO anon;
S:26856 GRANT ALL ON FUNCTION public.fn_norm_change(j jsonb) TO authenticated;
S:26857 GRANT ALL ON FUNCTION public.fn_norm_change(j jsonb) TO service_role;
```

## public.fn_notifications_staff_fanout — S:6857

```sql
S:6857 CREATE FUNCTION public.fn_notifications_staff_fanout() RETURNS trigger
S:6858     LANGUAGE plpgsql SECURITY DEFINER
S:6859     SET search_path TO 'public'
S:6860     AS $$
S:6863   if coalesce(new.payload->>'fanout', '') = '1' then return new; end if;
S:6866   if v_perm is null then return new; end if;
S:6868   if new.user_id is distinct from v_first then return new; end if;
S:6872      where p.role = 'staff' and p.status <> 'blocked' and public.fn_user_has_permission(p.id, v_perm);
S:26864 GRANT ALL ON FUNCTION public.fn_notifications_staff_fanout() TO anon;
S:26865 GRANT ALL ON FUNCTION public.fn_notifications_staff_fanout() TO authenticated;
S:26866 GRANT ALL ON FUNCTION public.fn_notifications_staff_fanout() TO service_role;
```

## public.fn_notify — S:6881

```sql
S:6881 CREATE FUNCTION public.fn_notify(p_user uuid, p_type text, p_payload jsonb) RETURNS void
S:6882     LANGUAGE plpgsql SECURITY DEFINER
S:6883     SET search_path TO 'public'
S:6884     AS $$
S:6886   if p_user is null then return; end if;
S:26873 REVOKE ALL ON FUNCTION public.fn_notify(p_user uuid, p_type text, p_payload jsonb) FROM PUBLIC;
S:26874 GRANT ALL ON FUNCTION public.fn_notify(p_user uuid, p_type text, p_payload jsonb) TO service_role;
```

## public.fn_notify_vendor_new_order — S:6895

```sql
S:6895 CREATE FUNCTION public.fn_notify_vendor_new_order(p_group uuid) RETURNS void
S:6896     LANGUAGE plpgsql SECURITY DEFINER
S:6897     SET search_path TO 'public'
S:6898     AS $$
S:6906   if g.owner_id is null or g.status = 'pending_payment' or g.status = 'cancelled' then return; end if;
S:26881 REVOKE ALL ON FUNCTION public.fn_notify_vendor_new_order(p_group uuid) FROM PUBLIC;
S:26882 GRANT ALL ON FUNCTION public.fn_notify_vendor_new_order(p_group uuid) TO service_role;
```

## public.fn_option_key_label — S:6918

```sql
S:6918 CREATE FUNCTION public.fn_option_key_label(p_key text, p_lang text) RETURNS text
S:6919     LANGUAGE sql STABLE
S:6920     SET search_path TO 'public'
S:6921     AS $_$
S:26889 GRANT ALL ON FUNCTION public.fn_option_key_label(p_key text, p_lang text) TO anon;
S:26890 GRANT ALL ON FUNCTION public.fn_option_key_label(p_key text, p_lang text) TO authenticated;
S:26891 GRANT ALL ON FUNCTION public.fn_option_key_label(p_key text, p_lang text) TO service_role;
```

## public.fn_orders_no_test_wallet — S:6937

```sql
S:6937 CREATE FUNCTION public.fn_orders_no_test_wallet() RETURNS trigger
S:6938     LANGUAGE plpgsql
S:6939     SET search_path TO 'public'
S:6940     AS $$
S:6942   if new.payment_mode = 'test' and coalesce(new.wallet_paid_piastres, 0) > 0 then
S:6943     raise exception 'test_mode_wallet' using errcode = 'P0001';
S:26898 GRANT ALL ON FUNCTION public.fn_orders_no_test_wallet() TO anon;
S:26899 GRANT ALL ON FUNCTION public.fn_orders_no_test_wallet() TO authenticated;
S:26900 GRANT ALL ON FUNCTION public.fn_orders_no_test_wallet() TO service_role;
```

## public.fn_orders_paid_notify_vendors — S:6953

```sql
S:6953 CREATE FUNCTION public.fn_orders_paid_notify_vendors() RETURNS trigger
S:6954     LANGUAGE plpgsql SECURITY DEFINER
S:6955     SET search_path TO 'public'
S:6956     AS $$
S:6959   if old.status = 'pending_payment' and new.status = 'processing' then
S:26907 GRANT ALL ON FUNCTION public.fn_orders_paid_notify_vendors() TO anon;
S:26908 GRANT ALL ON FUNCTION public.fn_orders_paid_notify_vendors() TO authenticated;
S:26909 GRANT ALL ON FUNCTION public.fn_orders_paid_notify_vendors() TO service_role;
```

## public.fn_ovg_new_order_notify — S:6972

```sql
S:6972 CREATE FUNCTION public.fn_ovg_new_order_notify() RETURNS trigger
S:6973     LANGUAGE plpgsql SECURITY DEFINER
S:6974     SET search_path TO 'public'
S:6975     AS $$
S:26916 GRANT ALL ON FUNCTION public.fn_ovg_new_order_notify() TO anon;
S:26917 GRANT ALL ON FUNCTION public.fn_ovg_new_order_notify() TO authenticated;
S:26918 GRANT ALL ON FUNCTION public.fn_ovg_new_order_notify() TO service_role;
```

## public.fn_ovg_shipped_notify — S:6986

```sql
S:6986 CREATE FUNCTION public.fn_ovg_shipped_notify() RETURNS trigger
S:6987     LANGUAGE plpgsql SECURITY DEFINER
S:6988     SET search_path TO 'public'
S:6989     AS $$
S:6992   if new.status = 'handed_to_carrier' and old.status is distinct from 'handed_to_carrier' then
S:6994     if o.user_id is not null then
S:26925 GRANT ALL ON FUNCTION public.fn_ovg_shipped_notify() TO anon;
S:26926 GRANT ALL ON FUNCTION public.fn_ovg_shipped_notify() TO authenticated;
S:26927 GRANT ALL ON FUNCTION public.fn_ovg_shipped_notify() TO service_role;
```

## public.fn_packaging_apply_payment — S:7009

```sql
S:7009 CREATE FUNCTION public.fn_packaging_apply_payment(p_number text, p_provider text, p_ref text, p_status text, p_amount integer, p_raw jsonb, p_method text DEFAULT 'card'::text, p_mode text DEFAULT NULL::text) RETURNS jsonb
S:7010     LANGUAGE plpgsql SECURITY DEFINER
S:7011     SET search_path TO 'public'
S:7012     AS $$
S:7020   if not found then return jsonb_build_object('ok', false, 'reason', 'order_not_found'); end if;
S:7021   if p_mode is not null and p_mode <> v_order.payment_mode then
S:7024   if exists (select 1 from public.packaging_payments where provider = p_provider and provider_ref = p_ref) then
S:7027   if p_status not in ('succeeded', 'failed') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
S:7031   if p_status = 'failed' then
S:7032     if v_due = 0 then return jsonb_build_object('ok', true, 'idempotent', true); end if;
S:7034     values (v_order.id, v_kind, p_method, p_provider, p_ref, coalesce(p_amount, 0), 'failed', 'declined', coalesce(p_raw, '{}'::jsonb), auth.uid(), v_order.payment_mode);
S:7039   if v_due = 0 then
S:7041     values (v_order.id, 'overpayment', p_method, p_provider, p_ref, coalesce(p_amount, 0), 'succeeded', 'order_not_awaiting_payment', coalesce(p_raw, '{}'::jsonb), auth.uid(), v_order.payment_mode);
S:7045   if p_amount is distinct from v_due then
S:7047     values (v_order.id, v_kind, p_method, p_provider, p_ref, coalesce(p_amount, 0), 'failed', 'amount_mismatch', coalesce(p_raw, '{}'::jsonb) || jsonb_build_object('expected', v_due), auth.uid(), v_order.payment_mode);
S:7052   values (v_order.id, v_kind, p_method, p_provider, p_ref, p_amount, 'succeeded', coalesce(p_raw, '{}'::jsonb), auth.uid(), v_order.payment_mode);
S:7057   if v_order.payment_plan = 'split' and v_order.payment_mode = 'live' then
S:26934 REVOKE ALL ON FUNCTION public.fn_packaging_apply_payment(p_number text, p_provider text, p_ref text, p_status text, p_amount integer, p_raw jsonb, p_method text, p_mode text) FROM PUBLIC;
S:26935 GRANT ALL ON FUNCTION public.fn_packaging_apply_payment(p_number text, p_provider text, p_ref text, p_status text, p_amount integer, p_raw jsonb, p_method text, p_mode text) TO service_role;
```

## public.fn_packaging_create_return — S:7083

```sql
S:7083 CREATE FUNCTION public.fn_packaging_create_return(p_order_id uuid, p_items jsonb, p_reason text, p_source text) RETURNS jsonb
S:7084     LANGUAGE plpgsql SECURITY DEFINER
S:7085     SET search_path TO 'public'
S:7086     AS $$
S:7094   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:7095   if p_source = 'vendor' and v_order.vendor_id is distinct from public.own_vendor_id() then
S:7098   if v_order.status <> 'delivered' then return jsonb_build_object('ok', false, 'reason', 'not_delivered'); end if;
S:7099   if p_source = 'vendor' and v_order.delivered_at + make_interval(days => (v_cfg->>'return_window_days')::int) < now() then
S:7102   if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then return jsonb_build_object('ok', false, 'reason', 'no_items'); end if;
S:7103   if p_source = 'vendor' and coalesce(trim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
S:7106   values (v_number, p_order_id, v_order.vendor_id, p_source, 'requested', left(coalesce(p_reason, ''), 1000), auth.uid())
S:7110     if not found then raise exception 'item_not_in_order' using errcode = 'P0001'; end if;
S:7114     if coalesce((e->>'qty')::int, 0) <= 0 or v_used + (e->>'qty')::int > v_oi.qty then
S:7115       raise exception 'qty_exceeded' using errcode = 'P0001';
S:7120   if p_source = 'vendor' then
S:26942 REVOKE ALL ON FUNCTION public.fn_packaging_create_return(p_order_id uuid, p_items jsonb, p_reason text, p_source text) FROM PUBLIC;
S:26943 GRANT ALL ON FUNCTION public.fn_packaging_create_return(p_order_id uuid, p_items jsonb, p_reason text, p_source text) TO service_role;
```

## public.fn_packaging_due_now — S:7189

```sql
S:7189 CREATE FUNCTION public.fn_packaging_due_now(p_order public.packaging_orders) RETURNS integer
S:7190     LANGUAGE sql IMMUTABLE
S:7191     AS $$
S:7192   select case when p_order.status <> 'pending_payment' then 0
S:26959 GRANT ALL ON FUNCTION public.fn_packaging_due_now(p_order public.packaging_orders) TO anon;
S:26960 GRANT ALL ON FUNCTION public.fn_packaging_due_now(p_order public.packaging_orders) TO authenticated;
S:26961 GRANT ALL ON FUNCTION public.fn_packaging_due_now(p_order public.packaging_orders) TO service_role;
```

## public.fn_packaging_event — S:7202

```sql
S:7202 CREATE FUNCTION public.fn_packaging_event(p_order uuid, p_return uuid, p_event text, p_note text, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS void
S:7203     LANGUAGE sql SECURITY DEFINER
S:7204     SET search_path TO 'public'
S:7205     AS $$
S:7207   values (p_order, p_return, p_event, nullif(trim(coalesce(p_note, '')), ''), coalesce(p_meta, '{}'::jsonb), auth.uid());
S:26968 REVOKE ALL ON FUNCTION public.fn_packaging_event(p_order uuid, p_return uuid, p_event text, p_note text, p_meta jsonb) FROM PUBLIC;
S:26969 GRANT ALL ON FUNCTION public.fn_packaging_event(p_order uuid, p_return uuid, p_event text, p_note text, p_meta jsonb) TO service_role;
```

## public.fn_packaging_notify_admins — S:7215

```sql
S:7215 CREATE FUNCTION public.fn_packaging_notify_admins(p_type text, p_ar text, p_en text, p_link text) RETURNS void
S:7216     LANGUAGE sql SECURITY DEFINER
S:7217     SET search_path TO 'public'
S:7218     AS $$
S:26976 REVOKE ALL ON FUNCTION public.fn_packaging_notify_admins(p_type text, p_ar text, p_en text, p_link text) FROM PUBLIC;
S:26977 GRANT ALL ON FUNCTION public.fn_packaging_notify_admins(p_type text, p_ar text, p_en text, p_link text) TO service_role;
```

## public.fn_packaging_order_cap_reached — S:7229

```sql
S:7229 CREATE FUNCTION public.fn_packaging_order_cap_reached(p_vendor uuid) RETURNS boolean
S:7230     LANGUAGE sql STABLE SECURITY DEFINER
S:7231     SET search_path TO 'public'
S:7232     AS $$
S:26984 REVOKE ALL ON FUNCTION public.fn_packaging_order_cap_reached(p_vendor uuid) FROM PUBLIC;
S:26985 GRANT ALL ON FUNCTION public.fn_packaging_order_cap_reached(p_vendor uuid) TO service_role;
```

## public.fn_packaging_refund_money — S:7249

```sql
S:7249 CREATE FUNCTION public.fn_packaging_refund_money(p_order public.packaging_orders, p_amount integer, p_method text, p_reference text, p_ref_key text, p_reason text) RETURNS void
S:7250     LANGUAGE plpgsql SECURITY DEFINER
S:7251     SET search_path TO 'public'
S:7252     AS $$
S:7254   if p_amount <= 0 then return; end if;
S:7255   if p_method = 'wallet' then
S:7263           p_ref_key, p_amount, 'succeeded', jsonb_build_object('reference', p_reference, 'reason', p_reason), auth.uid())
S:26992 REVOKE ALL ON FUNCTION public.fn_packaging_refund_money(p_order public.packaging_orders, p_amount integer, p_method text, p_reference text, p_ref_key text, p_reason text) FROM PUBLIC;
S:26993 GRANT ALL ON FUNCTION public.fn_packaging_refund_money(p_order public.packaging_orders, p_amount integer, p_method text, p_reference text, p_ref_key text, p_reason text) TO service_role;
```

## public.fn_packaging_restock — S:7276

```sql
S:7276 CREATE FUNCTION public.fn_packaging_restock(p_order uuid) RETURNS void
S:7277     LANGUAGE sql SECURITY DEFINER
S:7278     SET search_path TO 'public'
S:7279     AS $$
S:27000 REVOKE ALL ON FUNCTION public.fn_packaging_restock(p_order uuid) FROM PUBLIC;
S:27001 GRANT ALL ON FUNCTION public.fn_packaging_restock(p_order uuid) TO service_role;
```

## public.fn_packaging_settings — S:7290

```sql
S:7290 CREATE FUNCTION public.fn_packaging_settings() RETURNS jsonb
S:7291     LANGUAGE sql STABLE SECURITY DEFINER
S:7292     SET search_path TO 'public'
S:7293     AS $$
S:27008 GRANT ALL ON FUNCTION public.fn_packaging_settings() TO anon;
S:27009 GRANT ALL ON FUNCTION public.fn_packaging_settings() TO authenticated;
S:27010 GRANT ALL ON FUNCTION public.fn_packaging_settings() TO service_role;
```

## public.fn_penalty_rule_responsible_check — S:7310

```sql
S:7310 CREATE FUNCTION public.fn_penalty_rule_responsible_check() RETURNS trigger
S:7311     LANGUAGE plpgsql
S:7312     SET search_path TO 'public'
S:7313     AS $$
S:7315   if new.responsible_id is not null and not exists (
S:7318     raise exception 'responsible_not_staff' using errcode = '23514';
S:27017 REVOKE ALL ON FUNCTION public.fn_penalty_rule_responsible_check() FROM PUBLIC;
S:27018 GRANT ALL ON FUNCTION public.fn_penalty_rule_responsible_check() TO service_role;
```

## public.fn_pickup_billing_mode — S:7329

```sql
S:7329 CREATE FUNCTION public.fn_pickup_billing_mode() RETURNS text
S:7330     LANGUAGE sql STABLE SECURITY DEFINER
S:7331     SET search_path TO 'public'
S:7332     AS $$
S:27025 GRANT ALL ON FUNCTION public.fn_pickup_billing_mode() TO anon;
S:27026 GRANT ALL ON FUNCTION public.fn_pickup_billing_mode() TO authenticated;
S:27027 GRANT ALL ON FUNCTION public.fn_pickup_billing_mode() TO service_role;
```

## public.fn_post_earnings — S:7342

```sql
S:7342 CREATE FUNCTION public.fn_post_earnings(p_group_id uuid) RETURNS jsonb
S:7343     LANGUAGE plpgsql SECURITY DEFINER
S:7344     SET search_path TO 'public'
S:7345     AS $$
S:7347   if public.fn_is_test_order(null, p_group_id) then
S:27034 REVOKE ALL ON FUNCTION public.fn_post_earnings(p_group_id uuid) FROM PUBLIC;
S:27035 GRANT ALL ON FUNCTION public.fn_post_earnings(p_group_id uuid) TO service_role;
```

## public.fn_post_earnings_core — S:7358

```sql
S:7358 CREATE FUNCTION public.fn_post_earnings_core(p_group_id uuid) RETURNS jsonb
S:7359     LANGUAGE plpgsql SECURITY DEFINER
S:7360     SET search_path TO 'public'
S:7361     AS $$
S:7371   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:7372   if v_group.status <> 'delivered' then
S:7379   if v_platform_coupon then
S:27042 REVOKE ALL ON FUNCTION public.fn_post_earnings_core(p_group_id uuid) FROM PUBLIC;
S:27043 GRANT ALL ON FUNCTION public.fn_post_earnings_core(p_group_id uuid) TO service_role;
```

## public.fn_post_pickup_fee — S:7404

```sql
S:7404 CREATE FUNCTION public.fn_post_pickup_fee(p_group_id uuid) RETURNS jsonb
S:7405     LANGUAGE plpgsql SECURITY DEFINER
S:7406     SET search_path TO 'public'
S:7407     AS $$
S:7413   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:7414   if v_group.shipping_mode = 'vendor' then
S:27050 REVOKE ALL ON FUNCTION public.fn_post_pickup_fee(p_group_id uuid) FROM PUBLIC;
S:27051 GRANT ALL ON FUNCTION public.fn_post_pickup_fee(p_group_id uuid) TO service_role;
```

## public.fn_post_transaction — S:7426

```sql
S:7426 CREATE FUNCTION public.fn_post_transaction(p_vendor_id uuid, p_type text, p_amount bigint, p_reference text, p_reason text, p_order_id uuid DEFAULT NULL::uuid, p_group_id uuid DEFAULT NULL::uuid, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:7427     LANGUAGE plpgsql SECURITY DEFINER
S:7428     SET search_path TO 'public'
S:7429     AS $$
S:7432   if p_amount is null or p_amount = 0 then
S:7435   if (p_order_id is not null or p_group_id is not null) and public.fn_is_test_order(p_order_id, p_group_id) then
S:7441   if v_tx is not null then
S:7447       auth.uid(), coalesce(p_meta, '{}'::jsonb))
S:27058 REVOKE ALL ON FUNCTION public.fn_post_transaction(p_vendor_id uuid, p_type text, p_amount bigint, p_reference text, p_reason text, p_order_id uuid, p_group_id uuid, p_meta jsonb) FROM PUBLIC;
S:27059 GRANT ALL ON FUNCTION public.fn_post_transaction(p_vendor_id uuid, p_type text, p_amount bigint, p_reference text, p_reason text, p_order_id uuid, p_group_id uuid, p_meta jsonb) TO service_role;
```

## public.fn_product_slug — S:7462

```sql
S:7462 CREATE FUNCTION public.fn_product_slug(p_base text) RETURNS text
S:7463     LANGUAGE plpgsql SECURITY DEFINER
S:7464     SET search_path TO 'public'
S:7465     AS $$
S:7473   if length(v_base) > 120 then
S:7477     if position('-' in v_base) > 0 and v_cut >= 60 then
S:7484     if not exists (
S:27066 GRANT ALL ON FUNCTION public.fn_product_slug(p_base text) TO anon;
S:27067 GRANT ALL ON FUNCTION public.fn_product_slug(p_base text) TO authenticated;
S:27068 GRANT ALL ON FUNCTION public.fn_product_slug(p_base text) TO service_role;
```

## public.fn_products_guard_privileged — S:7500

```sql
S:7500 CREATE FUNCTION public.fn_products_guard_privileged() RETURNS trigger
S:7501     LANGUAGE plpgsql
S:7502     SET search_path TO 'public'
S:7503     AS $$
S:7505   if current_user <> 'authenticated' or public.has_permission('products.edit') then
S:7508   if tg_op = 'INSERT' then
S:27075 REVOKE ALL ON FUNCTION public.fn_products_guard_privileged() FROM PUBLIC;
S:27076 GRANT ALL ON FUNCTION public.fn_products_guard_privileged() TO service_role;
```

## public.fn_profiles_phone_unverify — S:7542

```sql
S:7542 CREATE FUNCTION public.fn_profiles_phone_unverify() RETURNS trigger
S:7543     LANGUAGE plpgsql SECURITY DEFINER
S:7544     SET search_path TO 'public'
S:7545     AS $$
S:7547   if new.phone is distinct from old.phone then
S:27083 GRANT ALL ON FUNCTION public.fn_profiles_phone_unverify() TO anon;
S:27084 GRANT ALL ON FUNCTION public.fn_profiles_phone_unverify() TO authenticated;
S:27085 GRANT ALL ON FUNCTION public.fn_profiles_phone_unverify() TO service_role;
```

## public.fn_promote_vendor_level — S:7560

```sql
S:7560 CREATE FUNCTION public.fn_promote_vendor_level(p_vendor_id uuid, p_to_level uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
S:7561     LANGUAGE plpgsql SECURITY DEFINER
S:7562     SET search_path TO 'public'
S:7563     AS $$
S:7566   if not public.has_permission('levels.manage') then
S:7567     raise exception 'forbidden_admin_only' using errcode = '42501';
S:7570   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:7571   if v_from = p_to_level then return jsonb_build_object('ok', true, 'duplicate', true); end if;
S:7575   values (p_vendor_id, v_from, p_to_level, auth.uid(), nullif(trim(coalesce(p_reason, '')), ''));
S:27092 REVOKE ALL ON FUNCTION public.fn_promote_vendor_level(p_vendor_id uuid, p_to_level uuid, p_reason text) FROM PUBLIC;
S:27093 GRANT ALL ON FUNCTION public.fn_promote_vendor_level(p_vendor_id uuid, p_to_level uuid, p_reason text) TO authenticated;
S:27094 GRANT ALL ON FUNCTION public.fn_promote_vendor_level(p_vendor_id uuid, p_to_level uuid, p_reason text) TO service_role;
```

## public.fn_recently_viewed_clear — S:7594

```sql
S:7594 CREATE FUNCTION public.fn_recently_viewed_clear() RETURNS integer
S:7595     LANGUAGE plpgsql SECURITY DEFINER
S:7596     SET search_path TO 'public'
S:7597     AS $$
S:7600   if auth.uid() is null then
S:7601     raise exception 'not_authenticated' using errcode = '42501';
S:7603   delete from public.recently_viewed where user_id = auth.uid();
S:27101 REVOKE ALL ON FUNCTION public.fn_recently_viewed_clear() FROM PUBLIC;
S:27102 GRANT ALL ON FUNCTION public.fn_recently_viewed_clear() TO authenticated;
S:27103 GRANT ALL ON FUNCTION public.fn_recently_viewed_clear() TO service_role;
```

## public.fn_recently_viewed_merge — S:7613

```sql
S:7613 CREATE FUNCTION public.fn_recently_viewed_merge(p_items jsonb) RETURNS integer
S:7614     LANGUAGE plpgsql SECURITY DEFINER
S:7615     SET search_path TO 'public'
S:7616     AS $$
S:7619   if auth.uid() is null then
S:7620     raise exception 'not_authenticated' using errcode = '42501';
S:7623     if v_item->>'product_id' is null then continue; end if;
S:7627       values (auth.uid(), (v_item->>'product_id')::uuid, v_at)
S:7634   perform public.fn_recently_viewed_prune(auth.uid());
S:7635   select count(*) into v_count from public.recently_viewed where user_id = auth.uid();
S:27110 REVOKE ALL ON FUNCTION public.fn_recently_viewed_merge(p_items jsonb) FROM PUBLIC;
S:27111 GRANT ALL ON FUNCTION public.fn_recently_viewed_merge(p_items jsonb) TO authenticated;
S:27112 GRANT ALL ON FUNCTION public.fn_recently_viewed_merge(p_items jsonb) TO service_role;
```

## public.fn_recently_viewed_prune — S:7644

```sql
S:7644 CREATE FUNCTION public.fn_recently_viewed_prune(p_user uuid) RETURNS void
S:7645     LANGUAGE sql SECURITY DEFINER
S:7646     SET search_path TO 'public'
S:7647     AS $$
S:27119 GRANT ALL ON FUNCTION public.fn_recently_viewed_prune(p_user uuid) TO anon;
S:27120 GRANT ALL ON FUNCTION public.fn_recently_viewed_prune(p_user uuid) TO authenticated;
S:27121 GRANT ALL ON FUNCTION public.fn_recently_viewed_prune(p_user uuid) TO service_role;
```

## public.fn_record_ad_event — S:7663

```sql
S:7663 CREATE FUNCTION public.fn_record_ad_event(p_campaign uuid, p_kind text, p_visitor_hash text, p_placement text) RETURNS void
S:7664     LANGUAGE plpgsql SECURITY DEFINER
S:7665     SET search_path TO 'public'
S:7666     AS $_$
S:7669   if p_kind is null or p_kind not in ('view', 'click') or p_visitor_hash is null or p_visitor_hash !~ '^[a-f0-9]{64}$' then return; end if;
S:7671   if not found or c.status <> 'active' or c.ends_at <= now() or c.started_at > now()
S:7675   if not found then return; end if;
S:27128 REVOKE ALL ON FUNCTION public.fn_record_ad_event(p_campaign uuid, p_kind text, p_visitor_hash text, p_placement text) FROM PUBLIC;
S:27129 GRANT ALL ON FUNCTION public.fn_record_ad_event(p_campaign uuid, p_kind text, p_visitor_hash text, p_placement text) TO service_role;
```

## public.fn_record_view — S:7693

```sql
S:7693 CREATE FUNCTION public.fn_record_view(p_product_id uuid) RETURNS void
S:7694     LANGUAGE plpgsql SECURITY DEFINER
S:7695     SET search_path TO 'public'
S:7696     AS $$
S:7698   if auth.uid() is null then
S:7699     raise exception 'not_authenticated' using errcode = '42501';
S:7701   if not public.product_is_public(p_product_id) then
S:7705   values (auth.uid(), p_product_id, now())
S:7707   perform public.fn_recently_viewed_prune(auth.uid());
S:27136 REVOKE ALL ON FUNCTION public.fn_record_view(p_product_id uuid) FROM PUBLIC;
S:27137 GRANT ALL ON FUNCTION public.fn_record_view(p_product_id uuid) TO authenticated;
S:27138 GRANT ALL ON FUNCTION public.fn_record_view(p_product_id uuid) TO service_role;
```

## public.fn_refund_apply — S:7715

```sql
S:7715 CREATE FUNCTION public.fn_refund_apply(p_req uuid, p_items jsonb, p_options jsonb, p_note text) RETURNS jsonb
S:7716     LANGUAGE plpgsql SECURITY DEFINER
S:7717     SET search_path TO 'public'
S:7718     AS $$
S:7737     if not found then raise exception 'bad_item' using errcode = 'P0001'; end if;
S:7741     if v_dec not in ('approve', 'partial', 'reject') then raise exception 'bad_decision' using errcode = 'P0001'; end if;
S:7742     if v_fault not in ('vendor', 'shipping', 'customer', 'defect') then raise exception 'bad_fault' using errcode = 'P0001'; end if;
S:7744     if v_dec <> 'reject' then
S:7745       if not exists (select 1 from public.order_vendor_groups g where g.id = v_ri.group_id and g.status = 'delivered') then
S:7746         raise exception 'group_not_delivered' using errcode = 'P0001';
S:7748       if v_ri.qty > (v_state->>'qty_left')::int then raise exception 'qty_exceeded' using errcode = 'P0001'; end if;
S:7755       if v_amt <= 0 then raise exception 'nothing_refundable' using errcode = 'P0001'; end if;
S:7756       if v_amt < v_full then v_dec := 'partial'; else v_dec := 'approve'; end if;
S:7772       decided_by = auth.uid(), decided_at = now()
S:7776   if exists (select 1 from public.refund_request_items where refund_request_id = p_req and decision is null) then
S:7777     raise exception 'undecided_items' using errcode = 'P0001';
S:7786   if v_approved = 0 then v_ship := 0; end if;
S:7791   if v_logistics not in ('awaiting_return', 'received', 'not_required') then v_logistics := 'awaiting_return'; end if;
S:7828     if v_vendor.fault_units > 0 and v_vendor.fault_debit - v_vendor.fault_normal > 0 then
S:7835     if v_vendor.fault_units > 0 and coalesce(v_charge_return, true) and v_logistics <> 'not_required' then
S:7859   if v_approved > 0 and v_logistics = 'received' then
S:27145 REVOKE ALL ON FUNCTION public.fn_refund_apply(p_req uuid, p_items jsonb, p_options jsonb, p_note text) FROM PUBLIC;
S:27146 GRANT ALL ON FUNCTION public.fn_refund_apply(p_req uuid, p_items jsonb, p_options jsonb, p_note text) TO service_role;
```

## public.fn_refund_close_exchange — S:7871

```sql
S:7871 CREATE FUNCTION public.fn_refund_close_exchange(p_req uuid) RETURNS void
S:7872     LANGUAGE plpgsql SECURITY DEFINER
S:7873     SET search_path TO 'public'
S:7874     AS $$
S:7876   update public.refund_requests set status = 'refunded', executed_at = now(), executed_by = auth.uid(),
S:7879   if found then
S:27153 REVOKE ALL ON FUNCTION public.fn_refund_close_exchange(p_req uuid) FROM PUBLIC;
S:27154 GRANT ALL ON FUNCTION public.fn_refund_close_exchange(p_req uuid) TO service_role;
```

## public.fn_refund_event — S:7889

```sql
S:7889 CREATE FUNCTION public.fn_refund_event(p_req uuid, p_event text, p_note text, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS void
S:7890     LANGUAGE sql SECURITY DEFINER
S:7891     SET search_path TO 'public'
S:7892     AS $$
S:7894   values (p_req, p_event, nullif(trim(coalesce(p_note, '')), ''), coalesce(p_meta, '{}'::jsonb), auth.uid());
S:27161 REVOKE ALL ON FUNCTION public.fn_refund_event(p_req uuid, p_event text, p_note text, p_meta jsonb) FROM PUBLIC;
S:27162 GRANT ALL ON FUNCTION public.fn_refund_event(p_req uuid, p_event text, p_note text, p_meta jsonb) TO service_role;
```

## public.fn_refund_item_fill — S:7902

```sql
S:7902 CREATE FUNCTION public.fn_refund_item_fill() RETURNS trigger
S:7903     LANGUAGE plpgsql SECURITY DEFINER
S:7904     SET search_path TO 'public'
S:7905     AS $$
S:27169 REVOKE ALL ON FUNCTION public.fn_refund_item_fill() FROM PUBLIC;
S:27170 GRANT ALL ON FUNCTION public.fn_refund_item_fill() TO service_role;
```

## public.fn_refund_item_mine — S:7917

```sql
S:7917 CREATE FUNCTION public.fn_refund_item_mine(p_item_id uuid) RETURNS boolean
S:7918     LANGUAGE sql STABLE SECURITY DEFINER
S:7919     SET search_path TO 'public'
S:7920     AS $$
S:7922                  where oi.id = p_item_id and oi.vendor_id = public.own_vendor_id());
S:27177 REVOKE ALL ON FUNCTION public.fn_refund_item_mine(p_item_id uuid) FROM PUBLIC;
S:27178 GRANT ALL ON FUNCTION public.fn_refund_item_mine(p_item_id uuid) TO authenticated;
S:27179 GRANT ALL ON FUNCTION public.fn_refund_item_mine(p_item_id uuid) TO service_role;
```

## public.fn_refund_line_state — S:7930

```sql
S:7930 CREATE FUNCTION public.fn_refund_line_state(p_item uuid, p_exclude uuid DEFAULT NULL::uuid) RETURNS jsonb
S:7931     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:7932     SET search_path TO 'public'
S:7933     AS $$
S:7941   if not found then return null; end if;
S:7945   if v_platform_coupon then
S:27186 REVOKE ALL ON FUNCTION public.fn_refund_line_state(p_item uuid, p_exclude uuid) FROM PUBLIC;
S:27187 GRANT ALL ON FUNCTION public.fn_refund_line_state(p_item uuid, p_exclude uuid) TO service_role;
```

## public.fn_refund_make_exchange — S:7972

```sql
S:7972 CREATE FUNCTION public.fn_refund_make_exchange(p_req uuid, p_destination text) RETURNS jsonb
S:7973     LANGUAGE plpgsql SECURITY DEFINER
S:7974     SET search_path TO 'public'
S:7975     AS $$
S:7995   if v_req.resolution = 'refund' or v_req.status <> 'approved' then
S:7998   if v_req.exchange_order_id is not null then
S:8001   if coalesce(p_destination, '') not in ('wallet', 'original') then
S:8002     raise exception 'destination_required' using errcode = 'P0001';
S:8004   if not exists (select 1 from public.refund_replacements where refund_request_id = p_req) then
S:8005     raise exception 'no_replacements' using errcode = 'P0001';
S:8015   -- method for the remainder (if any): the first one the settings allow
S:8021   if v_credit > 0 then
S:8025     if not coalesce((v_res->>'ok')::boolean, false) then
S:8026       raise exception 'wallet_failed' using errcode = 'P0001';
S:8058   if not coalesce((v_res->>'ok')::boolean, false) then
S:8059     raise exception '%', 'exchange_' || coalesce(v_res->>'reason', 'failed')
S:8070   if v_left > 0 and p_destination = 'original' then
S:8073     if not coalesce((v_res->>'ok')::boolean, false) then
S:8074       raise exception 'wallet_failed' using errcode = 'P0001';
S:8076   elsif v_left > 0 then
S:8079     if v_req.logistics_status = 'awaiting_return' then
S:8082       if not coalesce((v_res->>'ok')::boolean, false) then
S:8083         raise exception 'wallet_failed' using errcode = 'P0001';
S:8085       if v_res ? 'tx_id' then v_hold := v_left; end if;
S:8102   if v_due <= 0 and v_req.logistics_status <> 'awaiting_return' then
S:27194 REVOKE ALL ON FUNCTION public.fn_refund_make_exchange(p_req uuid, p_destination text) FROM PUBLIC;
S:27195 GRANT ALL ON FUNCTION public.fn_refund_make_exchange(p_req uuid, p_destination text) TO service_role;
```

## public.fn_refund_owned_by_me — S:8127

```sql
S:8127 CREATE FUNCTION public.fn_refund_owned_by_me(p_request_id uuid) RETURNS boolean
S:8128     LANGUAGE sql STABLE SECURITY DEFINER
S:8129     SET search_path TO 'public'
S:8130     AS $$
S:8132                  where rr.id = p_request_id and rr.user_id = auth.uid());
S:27202 REVOKE ALL ON FUNCTION public.fn_refund_owned_by_me(p_request_id uuid) FROM PUBLIC;
S:27203 GRANT ALL ON FUNCTION public.fn_refund_owned_by_me(p_request_id uuid) TO authenticated;
S:27204 GRANT ALL ON FUNCTION public.fn_refund_owned_by_me(p_request_id uuid) TO service_role;
```

## public.fn_refund_receive — S:8140

```sql
S:8140 CREATE FUNCTION public.fn_refund_receive(p_req uuid, p_note text) RETURNS jsonb
S:8141     LANGUAGE plpgsql SECURITY DEFINER
S:8142     SET search_path TO 'public'
S:8143     AS $$
S:8161   if coalesce(v_req.exchange_hold_piastres, 0) > 0 then
S:8164     if not coalesce((v_res->>'ok')::boolean, false) then
S:8165       raise exception 'wallet_failed' using errcode = 'P0001';
S:8175   if v_req.resolution <> 'refund' and v_req.exchange_order_id is not null
S:27211 REVOKE ALL ON FUNCTION public.fn_refund_receive(p_req uuid, p_note text) FROM PUBLIC;
S:27212 GRANT ALL ON FUNCTION public.fn_refund_receive(p_req uuid, p_note text) TO service_role;
```

## public.fn_refund_visible_to_vendor — S:8187

```sql
S:8187 CREATE FUNCTION public.fn_refund_visible_to_vendor(p_request_id uuid) RETURNS boolean
S:8188     LANGUAGE sql STABLE SECURITY DEFINER
S:8189     SET search_path TO 'public'
S:8190     AS $$
S:8196       and oi.vendor_id = public.own_vendor_id()
S:27219 REVOKE ALL ON FUNCTION public.fn_refund_visible_to_vendor(p_request_id uuid) FROM PUBLIC;
S:27220 GRANT ALL ON FUNCTION public.fn_refund_visible_to_vendor(p_request_id uuid) TO authenticated;
S:27221 GRANT ALL ON FUNCTION public.fn_refund_visible_to_vendor(p_request_id uuid) TO service_role;
```

## public.fn_vendor_featured_slots — S:8205

```sql
S:8205 CREATE FUNCTION public.fn_vendor_featured_slots(p_vendor uuid) RETURNS integer
S:8206     LANGUAGE sql STABLE SECURITY DEFINER
S:8207     SET search_path TO 'public'
S:8208     AS $$
S:27228 GRANT ALL ON FUNCTION public.fn_vendor_featured_slots(p_vendor uuid) TO anon;
S:27229 GRANT ALL ON FUNCTION public.fn_vendor_featured_slots(p_vendor uuid) TO authenticated;
S:27230 GRANT ALL ON FUNCTION public.fn_vendor_featured_slots(p_vendor uuid) TO service_role;
```

## public.fn_related_products — S:8911

```sql
S:8911 CREATE FUNCTION public.fn_related_products(p_product uuid, p_limit integer DEFAULT 16) RETURNS SETOF public.v_storefront_products
S:8912     LANGUAGE sql STABLE SECURITY DEFINER
S:8913     SET search_path TO 'public'
S:8914     AS $$
S:27550 REVOKE ALL ON FUNCTION public.fn_related_products(p_product uuid, p_limit integer) FROM PUBLIC;
S:27551 GRANT ALL ON FUNCTION public.fn_related_products(p_product uuid, p_limit integer) TO anon;
S:27552 GRANT ALL ON FUNCTION public.fn_related_products(p_product uuid, p_limit integer) TO authenticated;
S:27553 GRANT ALL ON FUNCTION public.fn_related_products(p_product uuid, p_limit integer) TO service_role;
```

## public.fn_release_earnings — S:8951

```sql
S:8951 CREATE FUNCTION public.fn_release_earnings() RETURNS jsonb
S:8952     LANGUAGE plpgsql SECURITY DEFINER
S:8953     SET search_path TO 'public'
S:8954     AS $$
S:8961   if auth.uid() is not null and not public.is_admin() then
S:8962     raise exception 'forbidden_admin_only' using errcode = '42501';
S:8976     if r.created_at < now() - make_interval(days => coalesce(v_hold_days, 14)) then
S:27560 REVOKE ALL ON FUNCTION public.fn_release_earnings() FROM PUBLIC;
S:27561 GRANT ALL ON FUNCTION public.fn_release_earnings() TO service_role;
```

## public.fn_request_refund — S:8998

```sql
S:8998 CREATE FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text DEFAULT 'refund'::text, p_replacements jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
S:8999     LANGUAGE plpgsql SECURITY DEFINER
S:9000     SET search_path TO 'public'
S:9001     AS $$
S:9003   v_uid uuid := auth.uid();
S:9019   if v_uid is null then
S:9024   if not found then
S:9027   if p_kind not in ('return', 'warranty') then
S:9030   if v_order.delivered_at is null then
S:9034   if v_order.delivered_at + make_interval(days => v_window_days) < now() then
S:9037   if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
S:9040   if v_resolution not in ('refund', 'same_product', 'other_products') then
S:9050     if not found then
S:9053     if v_qty <= 0 then
S:9056     if v_reason not in ('defect', 'wrong_item', 'damaged', 'not_received', 'change_of_mind') then
S:9065     if v_already + v_qty > v_oi.qty then
S:9073   if v_resolution <> 'refund' then
S:9075     if coalesce((v_settings->>'exchange_enabled')::boolean, true) = false then
S:9078     if jsonb_array_length(coalesce(p_replacements, '[]'::jsonb)) = 0 then
S:9081     if jsonb_array_length(p_replacements) > 10 then
S:9086       if v_qty <= 0 or v_qty > 20 then
S:9091       if not found then
S:9094       if v_var.id = any(v_seen) then
S:9098       if v_resolution = 'same_product' and not (v_var.product_id = any(v_products)) then
S:9101       if not public.fn_variant_sellable(v_var.id, v_qty)
S:9119   if v_resolution <> 'refund' then
S:27568 REVOKE ALL ON FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text, p_replacements jsonb) FROM PUBLIC;
S:27569 GRANT ALL ON FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text, p_replacements jsonb) TO authenticated;
S:27570 GRANT ALL ON FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text, p_replacements jsonb) TO service_role;
```

## public.fn_request_vendor_shipping — S:9155

```sql
S:9155 CREATE FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) RETURNS jsonb
S:9156     LANGUAGE plpgsql SECURITY DEFINER
S:9157     SET search_path TO 'public'
S:9158     AS $$
S:9163   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:9164   if v_group.vendor_id <> public.own_vendor_id() and not public.has_permission('shipping.manage') then
S:9165     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:9167   if v_group.shipping_mode <> 'vendor' then
S:9170   if v_group.vendor_ship_status in ('pending_admin','approved') then
S:9173     if v_group.vendor_ship_status = 'pending_admin' and v_group.status not in ('on_hold','delivered','cancelled') then
S:9180   if v_group.status in ('delivered','cancelled') then
S:9192   values (v_group.order_id, p_group_id, 'on_hold', 'vendor_shipping_requested', auth.uid());
S:27577 REVOKE ALL ON FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) FROM PUBLIC;
S:27578 GRANT ALL ON FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) TO authenticated;
S:27579 GRANT ALL ON FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) TO service_role;
```

## public.fn_request_withdrawal — S:9209

```sql
S:9209 CREATE FUNCTION public.fn_request_withdrawal(p_amount_piastres integer, p_method text, p_details jsonb) RETURNS jsonb
S:9210     LANGUAGE plpgsql SECURITY DEFINER
S:9211     SET search_path TO 'public'
S:9212     AS $$
S:9214   v_vendor uuid := public.own_vendor_id();
S:9221   if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:9222   if p_method not in ('wallet','bank','instapay') then
S:9226   if v_wallet is null then
S:9232   if p_amount_piastres < v_min then
S:9235   if p_amount_piastres > v_wallet.available_piastres then
S:9238   if exists (select 1 from public.withdrawal_requests
S:9244   values (v_vendor, p_amount_piastres, p_method, coalesce(p_details, '{}'::jsonb), auth.uid())
S:9250           'Withdrawal request held', auth.uid());
S:27586 REVOKE ALL ON FUNCTION public.fn_request_withdrawal(p_amount_piastres integer, p_method text, p_details jsonb) FROM PUBLIC;
S:27587 GRANT ALL ON FUNCTION public.fn_request_withdrawal(p_amount_piastres integer, p_method text, p_details jsonb) TO authenticated;
S:27588 GRANT ALL ON FUNCTION public.fn_request_withdrawal(p_amount_piastres integer, p_method text, p_details jsonb) TO service_role;
```

## public.fn_resolve_email_from_phone — S:9259

```sql
S:9259 CREATE FUNCTION public.fn_resolve_email_from_phone(p_phone_e164 text) RETURNS text
S:9260     LANGUAGE sql STABLE SECURITY DEFINER
S:9261     SET search_path TO 'public'
S:9262     AS $$
S:27595 REVOKE ALL ON FUNCTION public.fn_resolve_email_from_phone(p_phone_e164 text) FROM PUBLIC;
S:27596 GRANT ALL ON FUNCTION public.fn_resolve_email_from_phone(p_phone_e164 text) TO service_role;
```

## public.fn_resolve_role — S:9271

```sql
S:9271 CREATE FUNCTION public.fn_resolve_role(p_role text) RETURNS TABLE(base text, staff_role text)
S:9272     LANGUAGE sql STABLE SECURITY DEFINER
S:9273     SET search_path TO 'public'
S:9274     AS $$
S:27603 REVOKE ALL ON FUNCTION public.fn_resolve_role(p_role text) FROM PUBLIC;
S:27604 GRANT ALL ON FUNCTION public.fn_resolve_role(p_role text) TO service_role;
```

## public.fn_restore_variants — S:9286

```sql
S:9286 CREATE FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[]) RETURNS integer
S:9287     LANGUAGE plpgsql SECURITY DEFINER
S:9288     SET search_path TO 'public'
S:9289     AS $$
S:9291   v_user uuid := auth.uid();
S:9294   if v_user is null then
S:9295     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:9297   if not exists (
S:9301     raise exception 'not allowed: not your product' using errcode = '42501';
S:27611 REVOKE ALL ON FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[]) FROM PUBLIC;
S:27612 GRANT ALL ON FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[]) TO authenticated;
S:27613 GRANT ALL ON FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[]) TO service_role;
```

## public.fn_review_media_ok — S:9318

```sql
S:9318 CREATE FUNCTION public.fn_review_media_ok(p_media jsonb, p_uid uuid) RETURNS boolean
S:9319     LANGUAGE sql IMMUTABLE
S:9320     AS $$
S:9321   select jsonb_typeof(coalesce(p_media, '[]'::jsonb)) = 'array'
S:27620 GRANT ALL ON FUNCTION public.fn_review_media_ok(p_media jsonb, p_uid uuid) TO anon;
S:27621 GRANT ALL ON FUNCTION public.fn_review_media_ok(p_media jsonb, p_uid uuid) TO authenticated;
S:27622 GRANT ALL ON FUNCTION public.fn_review_media_ok(p_media jsonb, p_uid uuid) TO service_role;
```

## public.fn_save_children — S:9336

```sql
S:9336 CREATE FUNCTION public.fn_save_children(p_product_id uuid, p_children jsonb) RETURNS jsonb
S:9337     LANGUAGE plpgsql SECURITY DEFINER
S:9338     SET search_path TO 'public'
S:9339     AS $$
S:9341   v_user uuid := auth.uid();
S:9355   if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
S:9358   if v_product.id is null then raise exception 'not allowed: product not found' using errcode = '42501'; end if;
S:9360   if v_owner is distinct from v_user then
S:9362     if not public.has_permission('products.edit') then
S:9363       raise exception 'not allowed: product not found' using errcode = '42501';
S:9368     if v_product.rejected_final then
S:9369       raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
S:9371     if v_product.status in ('pending', 'approved') then
S:9380     elsif v_product.status not in ('draft', 'rejected') then
S:9381       raise exception 'product is locked in status %', v_product.status;
S:9389     if v_price is not null and v_price <= 0 then raise exception 'price must be positive'; end if;
S:9390     if v_sale is not null and (v_price is null or v_sale >= v_price) then
S:9391       raise exception 'sale price must be lower than the price';
S:9398     if v_sale is not null and v_s0 is null then v_s0 := now(); end if;
S:9399     if v_sale is null then v_s0 := null; v_s1 := null; end if;
S:9400     if v_s0 is not null and v_s1 is not null and v_s1 <= v_s0 then
S:9401       raise exception 'sale schedule end must be after the start';
S:9405     if v_group is not null and not exists (select 1 from public.variant_groups where id = v_group and product_id = p_product_id) then
S:9408     if v_group is null then
S:9436       if v_key = any(v_keys) then
S:9437         raise exception 'duplicate colour/size/RAM combination';
S:9440       if coalesce((s->>'stock')::integer, 0) < 0 then raise exception 'stock cannot be negative'; end if;
S:9451       if nullif(s->>'price_piastres', '') is not null then
S:9454         if v_rprice <= 0 then raise exception 'price must be positive'; end if;
S:9455         if v_rsale is not null and v_rsale >= v_rprice then raise exception 'sale price must be lower than the price'; end if;
S:9458         if v_rs0 is not null and v_rs1 is not null and v_rs1 <= v_rs0 then
S:9459           raise exception 'sale schedule end must be after the start';
S:9468       if v_variant is null then
S:9473       if v_variant is null then
S:9479       if s ? 'sku' then
S:9481         if v_custom_txt <> '' then v_sku := v_custom_txt; v_sku_custom := true; end if;
S:9484         if coalesce(v_old_custom, false) and v_old_sku is not null then v_sku := v_old_sku; v_sku_custom := true; end if;
S:9486       -- SKU must stay unique store-wide; suffix if another product took it
S:9487       if exists (select 1 from public.variants where sku = v_sku and deleted_at is null and id <> v_variant) then
S:9507   if exists (select 1 from public.variants v join public.variant_groups g on g.id = v.group_id
S:9511     raise exception 'mixed_options: every variant needs a colour once one variant has a colour';
S:9514   if exists (select 1 from public.variant_groups g where g.id = any(v_keep_groups) and g.color_option_id is not null
S:9516     raise exception 'duplicate_color: each colour can be used by one variant only';
S:9518   if exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.size_option_id is not null)
S:9520     raise exception 'mixed_options: every variant needs a size once one variant has a size';
S:9523   if exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.ram_option_id is not null)
S:9525     raise exception 'mixed_options: every row needs a RAM once one row has a RAM';
S:27629 REVOKE ALL ON FUNCTION public.fn_save_children(p_product_id uuid, p_children jsonb) FROM PUBLIC;
S:27630 GRANT ALL ON FUNCTION public.fn_save_children(p_product_id uuid, p_children jsonb) TO authenticated;
S:27631 GRANT ALL ON FUNCTION public.fn_save_children(p_product_id uuid, p_children jsonb) TO service_role;
```

## public.fn_save_product — S:9550

```sql
S:9550 CREATE FUNCTION public.fn_save_product(p_product jsonb, p_id uuid DEFAULT NULL::uuid) RETURNS jsonb
S:9551     LANGUAGE plpgsql SECURITY DEFINER
S:9552     SET search_path TO 'public'
S:9553     AS $$
S:9555   v_user      uuid := auth.uid();
S:9559   v_is_admin  boolean := false;
S:9575   if v_user is null then
S:9576     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:9579   if v_is_new then
S:9583     if v_vendor is null then
S:9584       raise exception 'not allowed: no store' using errcode = '42501';
S:9586     if exists (select 1 from public.vendors where id = v_vendor and status = 'pending') then
S:9587       raise exception 'vendor_under_review: the store is still under review' using errcode = 'P0001';
S:9592     if v_product.id is null then
S:9593       raise exception 'not allowed: product not found' using errcode = '42501';
S:9596     if v_vendor is null then
S:9598       if not public.has_permission('products.edit') then
S:9599         raise exception 'not allowed: product not found' using errcode = '42501';
S:9601       v_is_admin := true;
S:9606       if v_product.rejected_final then
S:9607         raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
S:9611       if v_product.status in ('pending', 'approved') then
S:9620       elsif v_product.status not in ('draft', 'rejected') then
S:9621         raise exception 'product is locked in status %', v_product.status;
S:9627   if v_cat is not null then
S:9631     if not v_is_leaf then
S:9632       raise exception 'category must be an active leaf category';
S:9639   if v_brand is not null and not exists (
S:9648     raise exception 'brand not found';
S:9650   if v_brand is not null
S:9658     raise exception 'brand_not_in_category';
S:9663   if v_sale_s is not null and v_sale_e is not null and v_sale_e <= v_sale_s then
S:9664     raise exception 'sale schedule end must be after the start';
S:9688   if v_product.shipping_mode = 'vendor' and public.fn_vendor_shipping_blocked(v_product.leaf_category_id) then
S:9692   if coalesce(v_product.slug_ar, '') = '' and coalesce(v_product.name_ar, '') <> '' then
S:9695   if coalesce(v_product.slug_en, '') = '' and coalesce(v_product.name_en, '') <> '' then
S:9699   if p_product ? 'attributes' then
S:9704       if v_attr.id is null then
S:9705         raise exception 'attribute % not found', v_val ->> 'attribute_id';
S:9707       if v_product.leaf_category_id is null
S:9709         raise exception 'attribute % does not belong to the product category', v_attr.code;
S:9721       if v_attr.type in ('enum', 'color') then
S:9722         if cardinality(v_opts) = 0 then
S:9725         if cardinality(v_opts) > 1 and not v_attr.is_multi then
S:9726           raise exception 'attribute % accepts a single option', v_attr.code;
S:9728         if exists (
S:9733           raise exception 'value for % must come from the admin options', v_attr.code;
S:9738         if v_allowed is not null and not (v_opts <@ v_allowed) then
S:9739           raise exception 'value for % is not offered in this category', v_attr.code;
S:9743         if nullif(v_val ->> 'value_text', '') is null and nullif(v_val ->> 'value_text_en', '') is null and nullif(v_val ->> 'value_number', '') is null
S:9790   if p_product ? 'media' then
S:9801   if p_product ? 'tag_ids' then
S:9809   if coalesce((p_product -> 'apply_defaults')::boolean, false) then
S:9819   values (v_user, case when v_is_new then 'product.create' when v_is_admin then 'product.admin_update' else 'product.update' end,
S:27638 REVOKE ALL ON FUNCTION public.fn_save_product(p_product jsonb, p_id uuid) FROM PUBLIC;
S:27639 GRANT ALL ON FUNCTION public.fn_save_product(p_product jsonb, p_id uuid) TO authenticated;
S:27640 GRANT ALL ON FUNCTION public.fn_save_product(p_product jsonb, p_id uuid) TO service_role;
```

## public.fn_save_variants — S:9837

```sql
S:9837 CREATE FUNCTION public.fn_save_variants(p_product_id uuid, p_rows jsonb) RETURNS jsonb
S:9838     LANGUAGE plpgsql SECURITY DEFINER
S:9839     SET search_path TO 'public'
S:9840     AS $$
S:9842   v_user      uuid := auth.uid();
S:9849   if v_user is null then
S:9850     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:9852   if not exists (
S:9856     raise exception 'not allowed: product not editable' using errcode = '42501';
S:9863     if v_variant.id is null then
S:9864       raise exception 'variant % not found', v_row ->> 'option_key';
S:9868     if v_seen_sku is null then
S:9869       raise exception 'SKU is required for every variant';
S:9871     if v_seen_sku = any(v_skus) then
S:9872       raise exception 'duplicate SKU % in this save', v_seen_sku;
S:9876     if coalesce((v_row ->> 'price_piastres')::int, 0) <= 0 then
S:9877       raise exception 'price is required for every variant';
S:9879     if (v_row ->> 'sale_price_piastres') is not null
S:9881       raise exception 'sale price must be lower than the price';
S:9883     if coalesce((v_row ->> 'stock')::int, -1) < 0 then
S:9884       raise exception 'stock cannot be negative';
S:27647 REVOKE ALL ON FUNCTION public.fn_save_variants(p_product_id uuid, p_rows jsonb) FROM PUBLIC;
S:27648 GRANT ALL ON FUNCTION public.fn_save_variants(p_product_id uuid, p_rows jsonb) TO authenticated;
S:27649 GRANT ALL ON FUNCTION public.fn_save_variants(p_product_id uuid, p_rows jsonb) TO service_role;
```

## public.fn_search_did_you_mean — S:9906

```sql
S:9906 CREATE FUNCTION public.fn_search_did_you_mean(p_q text) RETURNS text
S:9907     LANGUAGE sql STABLE SECURITY DEFINER
S:9908     SET search_path TO 'public'
S:9909     AS $$
S:27656 REVOKE ALL ON FUNCTION public.fn_search_did_you_mean(p_q text) FROM PUBLIC;
S:27657 GRANT ALL ON FUNCTION public.fn_search_did_you_mean(p_q text) TO authenticated;
S:27658 GRANT ALL ON FUNCTION public.fn_search_did_you_mean(p_q text) TO service_role;
S:27659 GRANT ALL ON FUNCTION public.fn_search_did_you_mean(p_q text) TO anon;
```

## public.fn_search_leaf_categories — S:9929

```sql
S:9929 CREATE FUNCTION public.fn_search_leaf_categories(p_q text, p_limit integer DEFAULT 20) RETURNS TABLE(id uuid, name_ar text, name_en text, path_ar text, path_en text, ids uuid[])
S:9930     LANGUAGE sql STABLE SECURITY DEFINER
S:9931     SET search_path TO 'public'
S:9932     AS $$
S:27666 REVOKE ALL ON FUNCTION public.fn_search_leaf_categories(p_q text, p_limit integer) FROM PUBLIC;
S:27667 GRANT ALL ON FUNCTION public.fn_search_leaf_categories(p_q text, p_limit integer) TO authenticated;
S:27668 GRANT ALL ON FUNCTION public.fn_search_leaf_categories(p_q text, p_limit integer) TO service_role;
```

## public.fn_search_match — S:9961

```sql
S:9961 CREATE FUNCTION public.fn_search_match(p_hay text, p_q text) RETURNS boolean
S:9962     LANGUAGE sql IMMUTABLE PARALLEL SAFE
S:9963     AS $$
S:9964   select not exists (
S:27675 GRANT ALL ON FUNCTION public.fn_search_match(p_hay text, p_q text) TO anon;
S:27676 GRANT ALL ON FUNCTION public.fn_search_match(p_hay text, p_q text) TO authenticated;
S:27677 GRANT ALL ON FUNCTION public.fn_search_match(p_hay text, p_q text) TO service_role;
```

## public.fn_search_products — S:9977

```sql
S:9977 CREATE FUNCTION public.fn_search_products(p_q text DEFAULT NULL::text, p_category uuid DEFAULT NULL::uuid, p_brand uuid DEFAULT NULL::uuid, p_attrs jsonb DEFAULT NULL::jsonb, p_price_min integer DEFAULT NULL::integer, p_price_max integer DEFAULT NULL::integer, p_rating numeric DEFAULT NULL::numeric, p_in_stock boolean DEFAULT NULL::boolean, p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 24, p_seed text DEFAULT NULL::text) RETURNS jsonb
S:9978     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:9979     SET search_path TO 'public'
S:9980     AS $_$
S:10011   if char_length(v_q) > 80 then
S:10016   if coalesce(p_seed, '') ~ '^[a-z0-9]{1,16}$' then
S:10024   if p_category is not null then
S:10026     if v_cat_path is null then
S:10035   if v_q <> '' then
S:10045   if p_category is not null then
S:10053   if p_brand is not null then
S:10057   if p_price_min is not null or p_price_max is not null then
S:10058     if p_price_min is not null then
S:10061     if p_price_max is not null then
S:10067   if p_rating is not null and p_rating >= 1 then
S:10071   if coalesce(p_in_stock, false) then
S:10078     if jsonb_typeof(v_attr_elem->'option_ids') = 'array'
S:10087   if v_attr_cond <> '' then
S:27684 REVOKE ALL ON FUNCTION public.fn_search_products(p_q text, p_category uuid, p_brand uuid, p_attrs jsonb, p_price_min integer, p_price_max integer, p_rating numeric, p_in_stock boolean, p_sort text, p_page integer, p_per_page integer, p_seed text) FROM PUBLIC;
S:27685 GRANT ALL ON FUNCTION public.fn_search_products(p_q text, p_category uuid, p_brand uuid, p_attrs jsonb, p_price_min integer, p_price_max integer, p_rating numeric, p_in_stock boolean, p_sort text, p_page integer, p_per_page integer, p_seed text) TO anon;
S:27686 GRANT ALL ON FUNCTION public.fn_search_products(p_q text, p_category uuid, p_brand uuid, p_attrs jsonb, p_price_min integer, p_price_max integer, p_rating numeric, p_in_stock boolean, p_sort text, p_page integer, p_per_page integer, p_seed text) TO authenticated;
S:27687 GRANT ALL ON FUNCTION public.fn_search_products(p_q text, p_category uuid, p_brand uuid, p_attrs jsonb, p_price_min integer, p_price_max integer, p_rating numeric, p_in_stock boolean, p_sort text, p_page integer, p_per_page integer, p_seed text) TO service_role;
```

## public.fn_search_suggestions — S:10202

```sql
S:10202 CREATE FUNCTION public.fn_search_suggestions(p_q text, p_limit integer DEFAULT 4) RETURNS jsonb
S:10203     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:10204     SET search_path TO 'public'
S:10205     AS $_$
S:10211   if char_length(v_q) < 2 then
S:10214   if char_length(v_q) > 60 then
S:27694 REVOKE ALL ON FUNCTION public.fn_search_suggestions(p_q text, p_limit integer) FROM PUBLIC;
S:27695 GRANT ALL ON FUNCTION public.fn_search_suggestions(p_q text, p_limit integer) TO authenticated;
S:27696 GRANT ALL ON FUNCTION public.fn_search_suggestions(p_q text, p_limit integer) TO service_role;
S:27697 GRANT ALL ON FUNCTION public.fn_search_suggestions(p_q text, p_limit integer) TO anon;
```

## public.fn_service_event — S:10283

```sql
S:10283 CREATE FUNCTION public.fn_service_event(p_order uuid, p_kind text, p_note text DEFAULT NULL::text, p_data jsonb DEFAULT '{}'::jsonb) RETURNS void
S:10284     LANGUAGE sql SECURITY DEFINER
S:10285     SET search_path TO 'public'
S:10286     AS $$
S:10288   values (p_order, p_kind, nullif(trim(coalesce(p_note, '')), ''), coalesce(p_data, '{}'::jsonb), auth.uid());
S:27704 REVOKE ALL ON FUNCTION public.fn_service_event(p_order uuid, p_kind text, p_note text, p_data jsonb) FROM PUBLIC;
S:27705 GRANT ALL ON FUNCTION public.fn_service_event(p_order uuid, p_kind text, p_note text, p_data jsonb) TO service_role;
```

## public.fn_service_notify_admins — S:10341

```sql
S:10341 CREATE FUNCTION public.fn_service_notify_admins(p_order public.service_orders, p_ar text, p_en text) RETURNS void
S:10342     LANGUAGE plpgsql SECURITY DEFINER
S:10343     SET search_path TO 'public'
S:10344     AS $$
S:27721 REVOKE ALL ON FUNCTION public.fn_service_notify_admins(p_order public.service_orders, p_ar text, p_en text) FROM PUBLIC;
S:27722 GRANT ALL ON FUNCTION public.fn_service_notify_admins(p_order public.service_orders, p_ar text, p_en text) TO service_role;
```

## public.fn_service_notify_vendor — S:10360

```sql
S:10360 CREATE FUNCTION public.fn_service_notify_vendor(p_order public.service_orders, p_kind text, p_ar text, p_en text) RETURNS void
S:10361     LANGUAGE plpgsql SECURITY DEFINER
S:10362     SET search_path TO 'public'
S:10363     AS $$
S:27729 REVOKE ALL ON FUNCTION public.fn_service_notify_vendor(p_order public.service_orders, p_kind text, p_ar text, p_en text) FROM PUBLIC;
S:27730 GRANT ALL ON FUNCTION public.fn_service_notify_vendor(p_order public.service_orders, p_kind text, p_ar text, p_en text) TO service_role;
```

## public.fn_service_take_wallet — S:10378

```sql
S:10378 CREATE FUNCTION public.fn_service_take_wallet(p_order public.service_orders) RETURNS public.service_orders
S:10379     LANGUAGE plpgsql SECURITY DEFINER
S:10380     SET search_path TO 'public'
S:10381     AS $$
S:10384   if p_order.amount_piastres > 0 then
S:10386     if coalesce(v_wallet.available_piastres, 0) < p_order.amount_piastres then
S:10387       raise exception 'insufficient_balance' using errcode = 'P0001';
S:27737 REVOKE ALL ON FUNCTION public.fn_service_take_wallet(p_order public.service_orders) FROM PUBLIC;
S:27738 GRANT ALL ON FUNCTION public.fn_service_take_wallet(p_order public.service_orders) TO service_role;
```

## public.fn_service_upload_limit — S:10448

```sql
S:10448 CREATE FUNCTION public.fn_service_upload_limit(p_svc public.services, p_qty integer) RETURNS integer
S:10449     LANGUAGE sql IMMUTABLE
S:10450     AS $$
S:10451   select case
S:27754 GRANT ALL ON FUNCTION public.fn_service_upload_limit(p_svc public.services, p_qty integer) TO anon;
S:27755 GRANT ALL ON FUNCTION public.fn_service_upload_limit(p_svc public.services, p_qty integer) TO authenticated;
S:27756 GRANT ALL ON FUNCTION public.fn_service_upload_limit(p_svc public.services, p_qty integer) TO service_role;
```

## public.fn_set_cod_collected — S:10463

```sql
S:10463 CREATE FUNCTION public.fn_set_cod_collected(p_order_id uuid) RETURNS jsonb
S:10464     LANGUAGE plpgsql SECURITY DEFINER
S:10465     SET search_path TO 'public'
S:10466     AS $$
S:10470   if not public.has_permission('orders.edit') or auth.uid() is null then
S:10471     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:10474   if not found then
S:10477   if v_order.payment_method <> 'cod' then
S:10480   if v_order.payment_status = 'cod_collected' then
S:10484   if exists (select 1 from public.orders where id = p_order_id and payment_status = 'cod_collected') then
S:10488   if not exists (select 1 from public.order_vendor_groups where order_id = p_order_id)
S:10495   values (p_order_id, v_order.status, 'cod_collected', auth.uid());
S:27763 REVOKE ALL ON FUNCTION public.fn_set_cod_collected(p_order_id uuid) FROM PUBLIC;
S:27764 GRANT ALL ON FUNCTION public.fn_set_cod_collected(p_order_id uuid) TO service_role;
S:27765 GRANT ALL ON FUNCTION public.fn_set_cod_collected(p_order_id uuid) TO authenticated;
```

## public.fn_set_preferred_locale — S:10504

```sql
S:10504 CREATE FUNCTION public.fn_set_preferred_locale(p_locale text) RETURNS boolean
S:10505     LANGUAGE plpgsql SECURITY DEFINER
S:10506     SET search_path TO 'public'
S:10507     AS $$
S:10509   if auth.uid() is null or p_locale not in ('ar','en') then return false; end if;
S:10510   update public.profiles set locale=p_locale where id=auth.uid() and locale is distinct from p_locale;
S:10511   return exists(select 1 from public.profiles where id=auth.uid());
S:27772 REVOKE ALL ON FUNCTION public.fn_set_preferred_locale(p_locale text) FROM PUBLIC;
S:27773 GRANT ALL ON FUNCTION public.fn_set_preferred_locale(p_locale text) TO authenticated;
S:27774 GRANT ALL ON FUNCTION public.fn_set_preferred_locale(p_locale text) TO service_role;
```

## public.fn_settings_regrace — S:10519

```sql
S:10519 CREATE FUNCTION public.fn_settings_regrace() RETURNS trigger
S:10520     LANGUAGE plpgsql SECURITY DEFINER
S:10521     SET search_path TO 'public'
S:10522     AS $$
S:10524   if new.key = 'verification'
S:27781 GRANT ALL ON FUNCTION public.fn_settings_regrace() TO anon;
S:27782 GRANT ALL ON FUNCTION public.fn_settings_regrace() TO authenticated;
S:27783 GRANT ALL ON FUNCTION public.fn_settings_regrace() TO service_role;
```

## public.fn_signup_phone_taken — S:10539

```sql
S:10539 CREATE FUNCTION public.fn_signup_phone_taken(p_phone text) RETURNS boolean
S:10540     LANGUAGE sql STABLE SECURITY DEFINER
S:10541     SET search_path TO 'public'
S:10542     AS $$
S:27790 REVOKE ALL ON FUNCTION public.fn_signup_phone_taken(p_phone text) FROM PUBLIC;
S:27791 GRANT ALL ON FUNCTION public.fn_signup_phone_taken(p_phone text) TO service_role;
```

## public.fn_size_options_for — S:10554

```sql
S:10554 CREATE FUNCTION public.fn_size_options_for(p_leaf uuid) RETURNS TABLE(option_id uuid, code text, label_ar text, label_en text, size_type_id uuid, type_name_ar text, type_name_en text, sort integer)
S:10555     LANGUAGE sql STABLE SECURITY DEFINER
S:10556     SET search_path TO 'public'
S:10557     AS $$
S:27798 GRANT ALL ON FUNCTION public.fn_size_options_for(p_leaf uuid) TO anon;
S:27799 GRANT ALL ON FUNCTION public.fn_size_options_for(p_leaf uuid) TO authenticated;
S:27800 GRANT ALL ON FUNCTION public.fn_size_options_for(p_leaf uuid) TO service_role;
```

## public.fn_store_private_preview — S:10573

```sql
S:10573 CREATE FUNCTION public.fn_store_private_preview(p_slug text) RETURNS jsonb
S:10574     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:10575     SET search_path TO 'public'
S:10576     AS $$
S:10579   if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'active') then return null; end if;
S:10581   if not found then return null; end if;
S:10582   if v.owner_id <> auth.uid()
S:10583     and not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'staff'))
S:10584     and not exists (select 1 from public.store_members where vendor_id = v.id and user_id = auth.uid()) then return null; end if;
S:27807 REVOKE ALL ON FUNCTION public.fn_store_private_preview(p_slug text) FROM PUBLIC;
S:27808 GRANT ALL ON FUNCTION public.fn_store_private_preview(p_slug text) TO authenticated;
S:27809 GRANT ALL ON FUNCTION public.fn_store_private_preview(p_slug text) TO service_role;
```

## public.fn_store_review_fields — S:10601

```sql
S:10601 CREATE FUNCTION public.fn_store_review_fields() RETURNS text[]
S:10602     LANGUAGE sql IMMUTABLE
S:10603     AS $$
S:10604   select array['store_name_ar', 'store_name_en', 'short_desc_ar', 'short_desc_en', 'welcome_msg_ar', 'welcome_msg_en',
S:27816 GRANT ALL ON FUNCTION public.fn_store_review_fields() TO anon;
S:27817 GRANT ALL ON FUNCTION public.fn_store_review_fields() TO authenticated;
S:27818 GRANT ALL ON FUNCTION public.fn_store_review_fields() TO service_role;
```

## public.fn_storefront_facet_defs — S:10614

```sql
S:10614 CREATE FUNCTION public.fn_storefront_facet_defs(p_category uuid) RETURNS TABLE(attribute_id uuid, code text, type text, unit text, sort integer, label_ar text, label_en text)
S:10615     LANGUAGE sql STABLE
S:10616     SET search_path TO 'public'
S:10617     AS $$
S:27825 REVOKE ALL ON FUNCTION public.fn_storefront_facet_defs(p_category uuid) FROM PUBLIC;
S:27826 GRANT ALL ON FUNCTION public.fn_storefront_facet_defs(p_category uuid) TO anon;
S:27827 GRANT ALL ON FUNCTION public.fn_storefront_facet_defs(p_category uuid) TO authenticated;
S:27828 GRANT ALL ON FUNCTION public.fn_storefront_facet_defs(p_category uuid) TO service_role;
```

## public.fn_submit_product — S:10630

```sql
S:10630 CREATE FUNCTION public.fn_submit_product(p_product_id uuid) RETURNS jsonb
S:10631     LANGUAGE plpgsql SECURITY DEFINER
S:10632     SET search_path TO 'public'
S:10633     AS $$
S:10635   v_user    uuid := auth.uid();
S:10646   if v_user is null then
S:10647     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:10650   if v_product.id is null then
S:10651     raise exception 'product not found';
S:10654   if v_vendor.owner_id <> v_user then
S:10655     raise exception 'not allowed: not your product' using errcode = '42501';
S:10657   if v_product.rejected_final then
S:10658     raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
S:10661   if v_product.status not in ('draft', 'rejected', 'pending', 'approved') then
S:10662     raise exception 'product is not submittable in status %', v_product.status;
S:10666   if not public.vendor_can_sell(v_vendor.id) then
S:10667     raise exception 'selling is blocked for this store (% / %)', v_vendor.status, v_vendor.verification_status
S:10672   if coalesce(v_product.name_ar, '') = '' or coalesce(v_product.name_en, '') = '' then
S:10675   if v_product.leaf_category_id is null then
S:10681     if not v_is_leaf then
S:10682       raise exception 'category must be a leaf category';
S:10685   if not exists (select 1 from public.product_media where product_id = v_product.id) then
S:10688   if not exists (
S:10695   if exists (
S:10716   if array_length(v_missing, 1) > 0 then
S:10717     raise exception 'product is incomplete: %', array_to_string(v_missing, ', ');
S:10720   if coalesce(v_config ->> 'review_required', 'true') = 'true' then
S:10734   if v_target = 'pending' then
S:27835 REVOKE ALL ON FUNCTION public.fn_submit_product(p_product_id uuid) FROM PUBLIC;
S:27836 GRANT ALL ON FUNCTION public.fn_submit_product(p_product_id uuid) TO authenticated;
S:27837 GRANT ALL ON FUNCTION public.fn_submit_product(p_product_id uuid) TO service_role;
```

## public.fn_submit_review — S:10753

```sql
S:10753 CREATE FUNCTION public.fn_submit_review(p_order_item_id uuid, p_rating numeric, p_title text, p_body text, p_media jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
S:10754     LANGUAGE plpgsql SECURITY DEFINER
S:10755     SET search_path TO 'public'
S:10756     AS $$
S:10758   v_uid uuid := auth.uid();
S:10762   if v_uid is null then
S:10766   if not found then
S:10769   if not exists (select 1 from public.orders o
S:10771     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:10773   if not exists (select 1 from public.orders o
S:10777   if exists (select 1 from public.reviews rw where rw.order_item_id = p_order_item_id) then
S:10780   if p_rating is null or p_rating < 0.5 or p_rating > 5 then
S:10783   if not public.fn_review_media_ok(p_media, v_uid) then
S:27844 REVOKE ALL ON FUNCTION public.fn_submit_review(p_order_item_id uuid, p_rating numeric, p_title text, p_body text, p_media jsonb) FROM PUBLIC;
S:27845 GRANT ALL ON FUNCTION public.fn_submit_review(p_order_item_id uuid, p_rating numeric, p_title text, p_body text, p_media jsonb) TO authenticated;
S:27846 GRANT ALL ON FUNCTION public.fn_submit_review(p_order_item_id uuid, p_rating numeric, p_title text, p_body text, p_media jsonb) TO service_role;
```

## public.fn_tsv_match — S:10800

```sql
S:10800 CREATE FUNCTION public.fn_tsv_match(p_id uuid, p_q text) RETURNS boolean
S:10801     LANGUAGE sql STABLE SECURITY DEFINER
S:10802     SET search_path TO 'public'
S:10803     AS $$
S:27853 REVOKE ALL ON FUNCTION public.fn_tsv_match(p_id uuid, p_q text) FROM PUBLIC;
S:27854 GRANT ALL ON FUNCTION public.fn_tsv_match(p_id uuid, p_q text) TO anon;
S:27855 GRANT ALL ON FUNCTION public.fn_tsv_match(p_id uuid, p_q text) TO authenticated;
S:27856 GRANT ALL ON FUNCTION public.fn_tsv_match(p_id uuid, p_q text) TO service_role;
```

## public.fn_update_group_status — S:10816

```sql
S:10816 CREATE FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) RETURNS jsonb
S:10817     LANGUAGE plpgsql SECURITY DEFINER
S:10818     SET search_path TO 'public'
S:10819     AS $$
S:10821   v_uid uuid := auth.uid();
S:10825   v_vendor_is_actor boolean := public.own_vendor_id() = (select vendor_id from public.order_vendor_groups where id = p_group_id);
S:10832   if v_uid is null then
S:10836   if not found then
S:10840   if not (public.has_permission('orders.edit') or v_vendor_is_actor) then
S:10841     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:10843   if p_status not in ('preparing','handed_to_carrier','out_for_delivery','delivered','cancelled') then
S:10846   if v_vendor_is_actor and not public.has_permission('orders.edit') then
S:10848     if v_group.shipping_mode = 'vendor' and v_group.vendor_ship_status in ('pending_admin','not_required','rejected')
S:10853     if p_status = 'cancelled' then
S:10854       return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:10856     if not (
S:10866   if v_group.status in ('delivered', 'cancelled') then
S:10869   if p_status <> 'cancelled' and v_order.status = 'pending_payment' then
S:10872   if p_status = 'cancelled' and not public.has_permission('orders.edit') then
S:10873     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:10875   if p_status = 'cancelled' and coalesce(trim(p_note), '') = '' then
S:10891   if p_status = 'handed_to_carrier' then
S:10893     if not coalesce((v_pickup->>'ok')::boolean, false) then
S:10899   if p_status = 'delivered' then
S:10903   if p_status = 'cancelled' then
S:10914   if v_all_delivered then
S:10923   elsif v_all_cancelled then
S:10928   if p_status = 'delivered' then
S:27863 REVOKE ALL ON FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) FROM PUBLIC;
S:27864 GRANT ALL ON FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) TO authenticated;
S:27865 GRANT ALL ON FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) TO service_role;
```

## public.fn_user_has_permission — S:10943

```sql
S:10943 CREATE FUNCTION public.fn_user_has_permission(p_user uuid, p_permission text) RETURNS boolean
S:10944     LANGUAGE sql STABLE SECURITY DEFINER
S:10945     SET search_path TO 'public'
S:10946     AS $$
S:27872 REVOKE ALL ON FUNCTION public.fn_user_has_permission(p_user uuid, p_permission text) FROM PUBLIC;
S:27873 GRANT ALL ON FUNCTION public.fn_user_has_permission(p_user uuid, p_permission text) TO service_role;
```

## public.fn_variant_sellable — S:10967

```sql
S:10967 CREATE FUNCTION public.fn_variant_sellable(p_variant uuid, p_qty integer) RETURNS boolean
S:10968     LANGUAGE sql STABLE SECURITY DEFINER
S:10969     SET search_path TO 'public'
S:10970     AS $$
S:27880 REVOKE ALL ON FUNCTION public.fn_variant_sellable(p_variant uuid, p_qty integer) FROM PUBLIC;
S:27881 GRANT ALL ON FUNCTION public.fn_variant_sellable(p_variant uuid, p_qty integer) TO service_role;
```

## public.fn_variant_unit_price — S:10987

```sql
S:10987 CREATE FUNCTION public.fn_variant_unit_price(p_variant uuid) RETURNS integer
S:10988     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:10989     SET search_path TO 'public'
S:10990     AS $$
S:11000   if not found or r.price_piastres is null then return null; end if;
S:11002   if r.sale_price_piastres is not null and r.sale_starts_at is not null and r.sale_starts_at <= now()
S:11014   if found and v_pct > 0 then
S:27888 REVOKE ALL ON FUNCTION public.fn_variant_unit_price(p_variant uuid) FROM PUBLIC;
S:27889 GRANT ALL ON FUNCTION public.fn_variant_unit_price(p_variant uuid) TO authenticated;
S:27890 GRANT ALL ON FUNCTION public.fn_variant_unit_price(p_variant uuid) TO service_role;
```

## public.fn_vendor_add_color — S:11025

```sql
S:11025 CREATE FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text DEFAULT NULL::text) RETURNS jsonb
S:11026     LANGUAGE plpgsql SECURITY DEFINER
S:11027     SET search_path TO 'public'
S:11028     AS $_$
S:11030   v_user uuid := auth.uid();
S:11037   if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
S:11038   if not (public.is_admin() or exists (select 1 from public.store_members m where m.user_id = v_user)
S:11040     raise exception 'not allowed: sellers only' using errcode = '42501';
S:11042   if v_hex !~ '^#[0-9A-F]{6}$' then raise exception 'bad_hex'; end if;
S:11043   if length(v_ar) < 2 then raise exception 'name_required'; end if;
S:11049   if v_row.id is null then
S:11051     if (select count(*) from public.attribute_options where created_by = v_user and is_custom) >= 30 then
S:11052       raise exception 'too_many_colors';
S:27897 REVOKE ALL ON FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text) FROM PUBLIC;
S:27898 GRANT ALL ON FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text) TO authenticated;
S:27899 GRANT ALL ON FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text) TO service_role;
```

## public.fn_vendor_analytics — S:11068

```sql
S:11068 CREATE FUNCTION public.fn_vendor_analytics(p_days integer DEFAULT 30) RETURNS jsonb
S:11069     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:11070     SET search_path TO 'public'
S:11071     AS $$
S:11073   v_vendor uuid := public.own_vendor_id();
S:11079   if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
S:27906 REVOKE ALL ON FUNCTION public.fn_vendor_analytics(p_days integer) FROM PUBLIC;
S:27907 GRANT ALL ON FUNCTION public.fn_vendor_analytics(p_days integer) TO authenticated;
S:27908 GRANT ALL ON FUNCTION public.fn_vendor_analytics(p_days integer) TO service_role;
```

## public.fn_vendor_autosave — S:11144

```sql
S:11144 CREATE FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) RETURNS jsonb
S:11145     LANGUAGE plpgsql SECURITY DEFINER
S:11146     SET search_path TO 'public'
S:11147     AS $$
S:11149   v_user   uuid := auth.uid();
S:11152   if v_user is null then
S:11153     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:11155   if p_step not between 1 and 6 then
S:11156     raise exception 'invalid onboarding step';
S:11160   if v_vendor.id is null then
S:11162     if coalesce(p_data ->> 'store_name_ar', '') = '' then
S:11174   if v_vendor.status not in ('draft', 'pending', 'rejected') then
S:11175     raise exception 'onboarding is locked for stores in status %', v_vendor.status;
S:27915 REVOKE ALL ON FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) FROM PUBLIC;
S:27916 GRANT ALL ON FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) TO authenticated;
S:27917 GRANT ALL ON FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) TO service_role;
```

## public.fn_vendor_cancel_ad_order — S:11213

```sql
S:11213 CREATE FUNCTION public.fn_vendor_cancel_ad_order(p_number text) RETURNS jsonb
S:11214     LANGUAGE plpgsql SECURITY DEFINER
S:11215     SET search_path TO 'public'
S:11216     AS $$
S:11219    where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
S:11220   if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
S:27924 GRANT ALL ON FUNCTION public.fn_vendor_cancel_ad_order(p_number text) TO anon;
S:27925 GRANT ALL ON FUNCTION public.fn_vendor_cancel_ad_order(p_number text) TO authenticated;
S:27926 GRANT ALL ON FUNCTION public.fn_vendor_cancel_ad_order(p_number text) TO service_role;
```

## public.fn_vendor_cancel_packaging_order — S:11229

```sql
S:11229 CREATE FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid) RETURNS jsonb
S:11230     LANGUAGE plpgsql SECURITY DEFINER
S:11231     SET search_path TO 'public'
S:11232     AS $$
S:11236   if not found or v_order.vendor_id is distinct from public.own_vendor_id() then
S:11239   if v_order.status <> 'pending_payment' or v_order.paid_piastres > 0 then
S:27933 REVOKE ALL ON FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid) FROM PUBLIC;
S:27934 GRANT ALL ON FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid) TO authenticated;
S:27935 GRANT ALL ON FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid) TO service_role;
```

## public.fn_vendor_cancel_service_order — S:11254

```sql
S:11254 CREATE FUNCTION public.fn_vendor_cancel_service_order(p_number text) RETURNS jsonb
S:11255     LANGUAGE plpgsql SECURITY DEFINER
S:11256     SET search_path TO 'public'
S:11257     AS $$
S:11261    where number = p_number and vendor_id = public.own_vendor_id() and status in ('pending_payment', 'awaiting_quote')
S:11263   if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
S:27942 GRANT ALL ON FUNCTION public.fn_vendor_cancel_service_order(p_number text) TO anon;
S:27943 GRANT ALL ON FUNCTION public.fn_vendor_cancel_service_order(p_number text) TO authenticated;
S:27944 GRANT ALL ON FUNCTION public.fn_vendor_cancel_service_order(p_number text) TO service_role;
```

## public.fn_vendor_cancel_store_change — S:11273

```sql
S:11273 CREATE FUNCTION public.fn_vendor_cancel_store_change() RETURNS jsonb
S:11274     LANGUAGE plpgsql SECURITY DEFINER
S:11275     SET search_path TO 'public'
S:11276     AS $$
S:11280    where v.id = r.vendor_id and v.owner_id = auth.uid() and r.status = 'pending';
S:27951 REVOKE ALL ON FUNCTION public.fn_vendor_cancel_store_change() FROM PUBLIC;
S:27952 GRANT ALL ON FUNCTION public.fn_vendor_cancel_store_change() TO authenticated;
S:27953 GRANT ALL ON FUNCTION public.fn_vendor_cancel_store_change() TO service_role;
```

## public.fn_vendor_category_rates — S:11289

```sql
S:11289 CREATE FUNCTION public.fn_vendor_category_rates() RETURNS TABLE(category_id uuid, percent numeric)
S:11290     LANGUAGE sql STABLE SECURITY DEFINER
S:11291     SET search_path TO 'public'
S:11292     AS $$
S:11296    where v.owner_id = auth.uid()
S:27960 REVOKE ALL ON FUNCTION public.fn_vendor_category_rates() FROM PUBLIC;
S:27961 GRANT ALL ON FUNCTION public.fn_vendor_category_rates() TO anon;
S:27962 GRANT ALL ON FUNCTION public.fn_vendor_category_rates() TO authenticated;
S:27963 GRANT ALL ON FUNCTION public.fn_vendor_category_rates() TO service_role;
```

## public.fn_vendor_commission_reduction — S:11305

```sql
S:11305 CREATE FUNCTION public.fn_vendor_commission_reduction(p_vendor uuid) RETURNS numeric
S:11306     LANGUAGE sql STABLE SECURITY DEFINER
S:11307     SET search_path TO 'public'
S:11308     AS $$
S:27970 REVOKE ALL ON FUNCTION public.fn_vendor_commission_reduction(p_vendor uuid) FROM PUBLIC;
S:27971 GRANT ALL ON FUNCTION public.fn_vendor_commission_reduction(p_vendor uuid) TO authenticated;
S:27972 GRANT ALL ON FUNCTION public.fn_vendor_commission_reduction(p_vendor uuid) TO service_role;
```

## public.fn_vendor_config — S:11320

```sql
S:11320 CREATE FUNCTION public.fn_vendor_config() RETURNS jsonb
S:11321     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:11322     SET search_path TO 'public'
S:11323     AS $$
S:27979 REVOKE ALL ON FUNCTION public.fn_vendor_config() FROM PUBLIC;
S:27980 GRANT ALL ON FUNCTION public.fn_vendor_config() TO authenticated;
S:27981 GRANT ALL ON FUNCTION public.fn_vendor_config() TO service_role;
```

## public.fn_vendor_dashboard_cards — S:11356

```sql
S:11356 CREATE FUNCTION public.fn_vendor_dashboard_cards(p_low_stock integer DEFAULT 5, p_unsold_days integer DEFAULT 10) RETURNS jsonb
S:11357     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:11358     SET search_path TO 'public'
S:11359     AS $$
S:11365   select * into v_vendor from public.vendors where owner_id = auth.uid();
S:11366   if v_vendor.id is null then return jsonb_build_object('ok', false); end if;
S:27988 REVOKE ALL ON FUNCTION public.fn_vendor_dashboard_cards(p_low_stock integer, p_unsold_days integer) FROM PUBLIC;
S:27989 GRANT ALL ON FUNCTION public.fn_vendor_dashboard_cards(p_low_stock integer, p_unsold_days integer) TO authenticated;
S:27990 GRANT ALL ON FUNCTION public.fn_vendor_dashboard_cards(p_low_stock integer, p_unsold_days integer) TO service_role;
```

## public.fn_vendor_deferred_status — S:11450

```sql
S:11450 CREATE FUNCTION public.fn_vendor_deferred_status() RETURNS jsonb
S:11451     LANGUAGE sql STABLE SECURITY DEFINER
S:11452     SET search_path TO 'public'
S:11453     AS $$
S:11463      where b.vendor_id = public.own_vendor_id() and b.status = 'open' and b.amount_piastres > 0
S:27997 REVOKE ALL ON FUNCTION public.fn_vendor_deferred_status() FROM PUBLIC;
S:27998 GRANT ALL ON FUNCTION public.fn_vendor_deferred_status() TO anon;
S:27999 GRANT ALL ON FUNCTION public.fn_vendor_deferred_status() TO authenticated;
S:28000 GRANT ALL ON FUNCTION public.fn_vendor_deferred_status() TO service_role;
```

## public.fn_vendor_documents_rereview — S:11473

```sql
S:11473 CREATE FUNCTION public.fn_vendor_documents_rereview() RETURNS trigger
S:11474     LANGUAGE plpgsql
S:11475     SET search_path TO 'public'
S:11476     AS $$
S:11478   if new.path is distinct from old.path then
S:28007 GRANT ALL ON FUNCTION public.fn_vendor_documents_rereview() TO anon;
S:28008 GRANT ALL ON FUNCTION public.fn_vendor_documents_rereview() TO authenticated;
S:28009 GRANT ALL ON FUNCTION public.fn_vendor_documents_rereview() TO service_role;
```

## public.fn_vendor_effective_commission — S:11492

```sql
S:11492 CREATE FUNCTION public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid DEFAULT NULL::uuid) RETURNS numeric
S:11493     LANGUAGE sql STABLE SECURITY DEFINER
S:11494     SET search_path TO 'public'
S:11495     AS $$
S:28016 REVOKE ALL ON FUNCTION public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid) FROM PUBLIC;
S:28017 GRANT ALL ON FUNCTION public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid) TO authenticated;
S:28018 GRANT ALL ON FUNCTION public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid) TO service_role;
```

## public.fn_vendor_event_opt — S:11504

```sql
S:11504 CREATE FUNCTION public.fn_vendor_event_opt(p_event_id uuid, p_status text) RETURNS jsonb
S:11505     LANGUAGE plpgsql SECURITY DEFINER
S:11506     SET search_path TO 'public'
S:11507     AS $$
S:11509   v_vendor uuid := public.own_vendor_id();
S:11514   if v_vendor is null then
S:11517   if p_status not in ('accepted', 'refused') then
S:11521   if not found then
S:11525   if v_event.ends_at is not null and v_event.ends_at < now() then
S:11536   values (auth.uid(), 'vendor.event.' || p_status, 'event_vendors',
S:28025 REVOKE ALL ON FUNCTION public.fn_vendor_event_opt(p_event_id uuid, p_status text) FROM PUBLIC;
S:28026 GRANT ALL ON FUNCTION public.fn_vendor_event_opt(p_event_id uuid, p_status text) TO authenticated;
S:28027 GRANT ALL ON FUNCTION public.fn_vendor_event_opt(p_event_id uuid, p_status text) TO service_role;
```

## public.fn_vendor_event_overview — S:11547

```sql
S:11547 CREATE FUNCTION public.fn_vendor_event_overview() RETURNS jsonb
S:11548     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:11549     SET search_path TO 'public'
S:11550     AS $$
S:11552   v_vendor uuid := public.own_vendor_id();
S:11554   if v_vendor is null then return '[]'::jsonb; end if;
S:28034 REVOKE ALL ON FUNCTION public.fn_vendor_event_overview() FROM PUBLIC;
S:28035 GRANT ALL ON FUNCTION public.fn_vendor_event_overview() TO authenticated;
S:28036 GRANT ALL ON FUNCTION public.fn_vendor_event_overview() TO service_role;
```

## public.fn_vendor_grace_start — S:11602

```sql
S:11602 CREATE FUNCTION public.fn_vendor_grace_start() RETURNS trigger
S:11603     LANGUAGE plpgsql
S:11604     AS $$
S:11605 begin
S:11606   if new.grace_until is not null and (tg_op = 'INSERT' or old.grace_until is null) then
S:28043 GRANT ALL ON FUNCTION public.fn_vendor_grace_start() TO anon;
S:28044 GRANT ALL ON FUNCTION public.fn_vendor_grace_start() TO authenticated;
S:28045 GRANT ALL ON FUNCTION public.fn_vendor_grace_start() TO service_role;
```

## public.fn_vendor_line_commission — S:11617

```sql
S:11617 CREATE FUNCTION public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid) RETURNS numeric
S:11618     LANGUAGE sql STABLE SECURITY DEFINER
S:11619     SET search_path TO 'public'
S:11620     AS $$
S:28052 REVOKE ALL ON FUNCTION public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid) FROM PUBLIC;
S:28053 GRANT ALL ON FUNCTION public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid) TO authenticated;
S:28054 GRANT ALL ON FUNCTION public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid) TO service_role;
```

## public.fn_vendor_mark_service_card — S:11641

```sql
S:11641 CREATE FUNCTION public.fn_vendor_mark_service_card(p_number text) RETURNS jsonb
S:11642     LANGUAGE plpgsql SECURITY DEFINER
S:11643     SET search_path TO 'public'
S:11644     AS $$
S:11647    where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
S:28061 GRANT ALL ON FUNCTION public.fn_vendor_mark_service_card(p_number text) TO anon;
S:28062 GRANT ALL ON FUNCTION public.fn_vendor_mark_service_card(p_number text) TO authenticated;
S:28063 GRANT ALL ON FUNCTION public.fn_vendor_mark_service_card(p_number text) TO service_role;
```

## public.fn_vendor_onboard — S:11656

```sql
S:11656 CREATE FUNCTION public.fn_vendor_onboard(p_data jsonb) RETURNS jsonb
S:11657     LANGUAGE plpgsql SECURITY DEFINER
S:11658     SET search_path TO 'public'
S:11659     AS $$
S:11661   v_user        uuid := auth.uid();
S:11672   if not exists (
S:11674     where v.owner_id = auth.uid() and d.type = 'national_id'
S:11675   ) then raise exception 'national_id_required'; end if;
S:11677   if v_user is null then
S:11678     raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
S:11680   if coalesce(v_config ->> 'registration_enabled', 'true') <> 'true' then
S:11681     raise exception 'vendor registration is disabled';
S:11685   if coalesce(p_data ->> 'store_name_ar', '') = '' or coalesce(p_data ->> 'store_name_en', '') = '' then
S:11686     raise exception 'store name (ar+en) is required';
S:11688   if jsonb_array_length(coalesce(p_data -> 'category_ids', '[]'::jsonb)) = 0 then
S:11689     raise exception 'at least one store category is required';
S:11692     if not exists (select 1 from public.categories c where c.id = v_cat and c.is_active and c.deleted_at is null) then
S:11693       raise exception 'invalid store category %', v_cat;
S:11696   if coalesce(p_data ->> 'governorate_id', '') = '' or coalesce(p_data ->> 'area_id', '') = '' then
S:11697     raise exception 'governorate and area are required';
S:11704   if not v_area_ok then
S:11705     raise exception 'area does not belong to the selected governorate';
S:11707   if coalesce(p_data ->> 'terms_version', '') <> coalesce(v_config ->> 'terms_version', '1.0')
S:11709     raise exception 'terms acceptance with typed signature is required';
S:11714   if not v_exists or not exists (select 1 from public.vendor_documents d where d.vendor_id = v_vendor.id and d.type = 'national_id') then
S:11715     raise exception 'national_id_required';
S:11719   if not v_exists then
S:11746     if v_vendor.status in ('draft', 'rejected') then
S:11748     elsif v_vendor.status = 'pending' then
S:11790   if v_vendor.verification_status = 'unverified' and v_vendor.grace_until is null then
S:28070 REVOKE ALL ON FUNCTION public.fn_vendor_onboard(p_data jsonb) FROM PUBLIC;
S:28071 GRANT ALL ON FUNCTION public.fn_vendor_onboard(p_data jsonb) TO authenticated;
S:28072 GRANT ALL ON FUNCTION public.fn_vendor_onboard(p_data jsonb) TO service_role;
```

## public.fn_vendor_order_snapshot — S:11831

```sql
S:11831 CREATE FUNCTION public.fn_vendor_order_snapshot(p_number text) RETURNS jsonb
S:11832     LANGUAGE sql STABLE SECURITY DEFINER
S:11833     SET search_path TO 'public'
S:11834     AS $$
S:11847                 where g.order_id = o.id and g.vendor_id = public.own_vendor_id());
S:28079 REVOKE ALL ON FUNCTION public.fn_vendor_order_snapshot(p_number text) FROM PUBLIC;
S:28080 GRANT ALL ON FUNCTION public.fn_vendor_order_snapshot(p_number text) TO authenticated;
S:28081 GRANT ALL ON FUNCTION public.fn_vendor_order_snapshot(p_number text) TO service_role;
```

## public.fn_vendor_orders_list — S:11855

```sql
S:11855 CREATE FUNCTION public.fn_vendor_orders_list() RETURNS jsonb
S:11856     LANGUAGE sql STABLE SECURITY DEFINER
S:11857     SET search_path TO 'public'
S:11858     AS $$
S:11875   where g.vendor_id = public.own_vendor_id();
S:28088 REVOKE ALL ON FUNCTION public.fn_vendor_orders_list() FROM PUBLIC;
S:28089 GRANT ALL ON FUNCTION public.fn_vendor_orders_list() TO authenticated;
S:28090 GRANT ALL ON FUNCTION public.fn_vendor_orders_list() TO service_role;
```

## public.fn_vendor_orders_page — S:11883

```sql
S:11883 CREATE FUNCTION public.fn_vendor_orders_page(p_status text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 30) RETURNS jsonb
S:11884     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:11885     SET search_path TO 'public'
S:11886     AS $$
S:11888   v_vendor uuid := public.own_vendor_id();
S:11898   if v_vendor is null then
S:11936   if v_total = 0 and v_offset > 0 then
S:28097 REVOKE ALL ON FUNCTION public.fn_vendor_orders_page(p_status text, p_q text, p_page integer, p_per_page integer) FROM PUBLIC;
S:28098 GRANT ALL ON FUNCTION public.fn_vendor_orders_page(p_status text, p_q text, p_page integer, p_per_page integer) TO authenticated;
S:28099 GRANT ALL ON FUNCTION public.fn_vendor_orders_page(p_status text, p_q text, p_page integer, p_per_page integer) TO service_role;
```

## public.fn_vendor_pay_service_wallet — S:11969

```sql
S:11969 CREATE FUNCTION public.fn_vendor_pay_service_wallet(p_number text) RETURNS jsonb
S:11970     LANGUAGE plpgsql SECURITY DEFINER
S:11971     SET search_path TO 'public'
S:11972     AS $$
S:11976   select * into v_order from public.service_orders where number = p_number and vendor_id = public.own_vendor_id() for update;
S:11977   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:11978   if v_order.status <> 'pending_payment' then return jsonb_build_object('ok', false, 'reason', 'not_awaiting_payment'); end if;
S:28106 GRANT ALL ON FUNCTION public.fn_vendor_pay_service_wallet(p_number text) TO anon;
S:28107 GRANT ALL ON FUNCTION public.fn_vendor_pay_service_wallet(p_number text) TO authenticated;
S:28108 GRANT ALL ON FUNCTION public.fn_vendor_pay_service_wallet(p_number text) TO service_role;
```

## public.fn_vendor_place_ad_order — S:11990

```sql
S:11990 CREATE FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb) RETURNS jsonb
S:11991     LANGUAGE plpgsql SECURITY DEFINER
S:11992     SET search_path TO 'public'
S:11993     AS $$
S:12005   select * into v_vendor from public.vendors where id = public.own_vendor_id();
S:12006   if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12007   if v_vendor.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
S:12008   if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
S:12010   if found then
S:12011     if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12015   if v_method not in ('card', 'wallet') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
S:12017   if not found or not v_pkg.is_active or v_pkg.visibility <> 'vendors' then return jsonb_build_object('ok', false, 'reason', 'package_unavailable'); end if;
S:12022     if not found then return jsonb_build_object('ok', false, 'reason', 'bad_package'); end if;
S:12024     if v_place.kind <> 'service' and v_n <> coalesce((v_item->>'count')::int, 1) then
S:12028       if v_place.needs_product then
S:12029         if not exists (select 1 from public.products p where p.id = nullif(v_a->>'product_id', '')::uuid
S:12034       if v_place.code = 'offer_campaign' and not exists (select 1 from public.v_storefront_products sp
S:12038       if v_place.needs_image and coalesce(v_a->>'image_path', '') !~ ('^u/' || auth.uid()::text || '/') then
S:12041       if v_place.code = 'home_section' and coalesce(v_a->>'section', '') not in ('best', 'discounts', 'best_selling', 'top_rated', 'recent') then
S:12044       if v_place.code = 'category_featured'  -- banner slots are filled by the admin
S:12048       if v_place.code = 'home_spot' and coalesce(v_a->>'spot', '') <> '' and coalesce(v_a->>'spot', '') not in ('after_brands', 'after_categories', 'after_best', 'after_best_selling',
S:12052       if v_place.code = 'popup' and jsonb_array_length(coalesce(v_item->'templates', '[]'::jsonb)) > 0
S:12064       'pending_payment', 'unpaid', left(coalesce(p_payload->>'notes', ''), 1000), auth.uid())
S:12067   if v_method = 'wallet' or v_price = 0 then
S:12068     if v_price > 0 then
S:12070       if coalesce(v_wallet.available_piastres, 0) < v_price then
S:12071         raise exception 'insufficient_balance' using errcode = 'P0001';
S:28115 REVOKE ALL ON FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb) FROM PUBLIC;
S:28116 GRANT ALL ON FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb) TO authenticated;
S:28117 GRANT ALL ON FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb) TO service_role;
```

## public.fn_vendor_place_packaging_order — S:12091

```sql
S:12091 CREATE FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb) RETURNS jsonb
S:12092     LANGUAGE plpgsql SECURITY DEFINER
S:12093     SET search_path TO 'public'
S:12094     AS $$
S:12108   select * into v_vendor from public.vendors where id = public.own_vendor_id();
S:12109   if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12110   if v_vendor.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
S:12111   if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
S:12113   if found then
S:12114     if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12118   if v_plan not in ('full', 'split') or v_method not in ('card', 'cod', 'deferred') then
S:12121   if v_plan = 'split' and v_method <> 'card' then return jsonb_build_object('ok', false, 'reason', 'split_requires_card'); end if;
S:12122   if v_plan = 'split' and not (v_cfg->>'split_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'split_disabled'); end if;
S:12123   if v_method = 'cod' and not (v_cfg->>'cod_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'cod_disabled'); end if;
S:12124   if v_method = 'deferred' and not (v_cfg->>'deferred_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'deferred_disabled'); end if;
S:12125   if v_method = 'deferred' and v_plan <> 'full' then return jsonb_build_object('ok', false, 'reason', 'bad_plan'); end if;
S:12126   if v_method = 'deferred' and (select count(*) from public.packaging_balances b
S:12130   if v_plan = 'split' and (select count(*) from public.packaging_balances b
S:12137   if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
S:12150       auth.uid(), 'pending_payment', v_plan, v_method, 'unpaid', 1, v_ship, 1 + v_ship,
S:12161     if not found or not v_item.is_active or v_item.deleted_at is not null then
S:12162       raise exception 'item_unavailable' using errcode = 'P0001';
S:12164     if v_line.qty is null or v_line.qty <= 0 then raise exception 'bad_qty' using errcode = 'P0001'; end if;
S:12165     if v_line.unit = 'meter' then
S:12166       if v_item.meter_price_piastres is null then raise exception 'bad_unit' using errcode = 'P0001'; end if;
S:12168     elsif v_line.unit = 'roll' and v_item.unit = 'roll' then
S:12169       if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
S:12170         raise exception 'qty_out_of_range' using errcode = 'P0001';
S:12173     elsif v_line.unit = 'piece' and v_item.unit = 'piece' then
S:12174       if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
S:12175         raise exception 'qty_out_of_range' using errcode = 'P0001';
S:12179       raise exception 'bad_unit' using errcode = 'P0001';
S:12181     if v_base > v_item.stock_base then raise exception 'out_of_stock' using errcode = 'P0001'; end if;
S:12191   if v_plan = 'split' then v_deposit := ceil(v_total * (v_cfg->>'split_percent')::numeric / 100)::int; end if;
S:12199   if v_method = 'deferred' then
S:28124 REVOKE ALL ON FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb) FROM PUBLIC;
S:28125 GRANT ALL ON FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb) TO authenticated;
S:28126 GRANT ALL ON FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb) TO service_role;
```

## public.fn_vendor_place_service_order — S:12221

```sql
S:12221 CREATE FUNCTION public.fn_vendor_place_service_order(p_payload jsonb) RETURNS jsonb
S:12222     LANGUAGE plpgsql SECURITY DEFINER
S:12223     SET search_path TO 'public'
S:12224     AS $_$
S:12235   select * into v_vendor from public.vendors where id = public.own_vendor_id();
S:12236   if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12237   if v_vendor.status in ('rejected', 'suspended') then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
S:12238   if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
S:12240   if found then
S:12241     if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12246   if not found or not v_svc.is_active or v_svc.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'service_unavailable'); end if;
S:12247   if v_svc.pricing <> 'quote' and v_method not in ('card', 'wallet') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
S:12250   if v_qty < v_svc.min_qty or v_qty > v_svc.max_qty then return jsonb_build_object('ok', false, 'reason', 'bad_quantity'); end if;
S:12257    where x ~ ('^u/' || auth.uid()::text || '/[A-Za-z0-9._-]+$');
S:12258   if v_svc.upload_mode = 'work' then
S:12259     if coalesce(array_length(v_files, 1), 0) = 0 then return jsonb_build_object('ok', false, 'reason', 'files_required'); end if;
S:12260     if v_svc.pricing = 'per_unit' then v_qty := array_length(v_files, 1); end if;
S:12261     if v_qty < v_svc.min_qty or v_qty > v_svc.max_qty then return jsonb_build_object('ok', false, 'reason', 'bad_quantity'); end if;
S:12263   if coalesce(array_length(v_files, 1), 0) > public.fn_service_upload_limit(v_svc, v_qty) then
S:12267   if v_date is not null and v_date < current_date then v_date := null; end if;
S:12276       left(coalesce(p_payload->>'brief', ''), 3000), v_products, v_files, v_date, auth.uid())
S:12280   if v_svc.pricing = 'quote' then
S:12282   elsif v_method = 'wallet' or v_amount = 0 then
S:28133 REVOKE ALL ON FUNCTION public.fn_vendor_place_service_order(p_payload jsonb) FROM PUBLIC;
S:28134 GRANT ALL ON FUNCTION public.fn_vendor_place_service_order(p_payload jsonb) TO authenticated;
S:28135 GRANT ALL ON FUNCTION public.fn_vendor_place_service_order(p_payload jsonb) TO service_role;
```

## public.fn_vendor_propose_brand — S:12298

```sql
S:12298 CREATE FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid) RETURNS jsonb
S:12299     LANGUAGE plpgsql SECURITY DEFINER
S:12300     SET search_path TO 'public'
S:12301     AS $$
S:12303   v_user   uuid := auth.uid();
S:12316   if v_vendor is null then
S:12317     raise exception 'not allowed: no store' using errcode = '42501';
S:12319   if char_length(v_ar) < 2 or char_length(v_ar) > 60
S:12327   if v_cat.id is null then
S:12341   if v_exist.id is not null then
S:12342     if v_exist.is_active and v_exist.review_status = 'approved' then
S:12350     elsif v_exist.review_status = 'pending' then
S:12362   if v_count >= 20 then
S:28142 REVOKE ALL ON FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid) FROM PUBLIC;
S:28143 GRANT ALL ON FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid) TO authenticated;
S:28144 GRANT ALL ON FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid) TO service_role;
```

## public.fn_vendor_reopen_product — S:12393

```sql
S:12393 CREATE FUNCTION public.fn_vendor_reopen_product(p_product_id uuid) RETURNS jsonb
S:12394     LANGUAGE plpgsql SECURITY DEFINER
S:12395     SET search_path TO 'public'
S:12396     AS $$
S:12398   v_user uuid := auth.uid();
S:12403   if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
S:12408   if v_product.id is null then raise exception 'not allowed: not your product' using errcode = '42501'; end if;
S:12409   if v_product.status not in ('approved', 'pending') then
S:28151 REVOKE ALL ON FUNCTION public.fn_vendor_reopen_product(p_product_id uuid) FROM PUBLIC;
S:28152 GRANT ALL ON FUNCTION public.fn_vendor_reopen_product(p_product_id uuid) TO authenticated;
S:28153 GRANT ALL ON FUNCTION public.fn_vendor_reopen_product(p_product_id uuid) TO service_role;
```

## public.fn_vendor_request_packaging_return — S:12426

```sql
S:12426 CREATE FUNCTION public.fn_vendor_request_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) RETURNS jsonb
S:12427     LANGUAGE plpgsql SECURITY DEFINER
S:12428     SET search_path TO 'public'
S:12429     AS $$
S:28160 REVOKE ALL ON FUNCTION public.fn_vendor_request_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) FROM PUBLIC;
S:28161 GRANT ALL ON FUNCTION public.fn_vendor_request_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) TO authenticated;
S:28162 GRANT ALL ON FUNCTION public.fn_vendor_request_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) TO service_role;
```

## public.fn_vendor_request_store_change — S:12440

```sql
S:12440 CREATE FUNCTION public.fn_vendor_request_store_change(p_changes jsonb) RETURNS jsonb
S:12441     LANGUAGE plpgsql SECURITY DEFINER
S:12442     SET search_path TO 'public'
S:12443     AS $$
S:12453   select * into v_vendor from public.vendors where owner_id = auth.uid();
S:12454   if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
S:12455   if p_changes is null or jsonb_typeof(p_changes) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'bad_payload'); end if;
S:12458     if p_changes ? f and public.fn_norm_change(p_changes -> f) is distinct from public.fn_norm_change(v_old -> f) then
S:12463   if (v_changes ? 'store_name_ar' and btrim(coalesce(v_changes ->> 'store_name_ar', '')) = '')
S:12470   if v_changes = '{}'::jsonb then
S:12474   values (v_vendor.id, v_changes, v_prev, auth.uid()) returning id into v_id;
S:28169 REVOKE ALL ON FUNCTION public.fn_vendor_request_store_change(p_changes jsonb) FROM PUBLIC;
S:28170 GRANT ALL ON FUNCTION public.fn_vendor_request_store_change(p_changes jsonb) TO authenticated;
S:28171 GRANT ALL ON FUNCTION public.fn_vendor_request_store_change(p_changes jsonb) TO service_role;
```

## public.fn_vendor_resubmit_verification — S:12486

```sql
S:12486 CREATE FUNCTION public.fn_vendor_resubmit_verification() RETURNS jsonb
S:12487     LANGUAGE plpgsql SECURITY DEFINER
S:12488     SET search_path TO 'public'
S:12489     AS $$
S:12493   select * into v from public.vendors where owner_id = auth.uid();
S:12494   if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
S:12495   if v.verification_status not in ('unverified', 'needs_changes', 'rejected', 'grace_expired') then
S:12498   if exists (select 1 from public.vendor_documents where vendor_id = v.id and status = 'rejected') then
S:28178 REVOKE ALL ON FUNCTION public.fn_vendor_resubmit_verification() FROM PUBLIC;
S:28179 GRANT ALL ON FUNCTION public.fn_vendor_resubmit_verification() TO authenticated;
S:28180 GRANT ALL ON FUNCTION public.fn_vendor_resubmit_verification() TO service_role;
```

## public.fn_vendor_service_feedback — S:12511

```sql
S:12511 CREATE FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:12512     LANGUAGE plpgsql SECURITY DEFINER
S:12513     SET search_path TO 'public'
S:12514     AS $$
S:12517   select * into v_order from public.service_orders where number = p_number and vendor_id = public.own_vendor_id() for update;
S:12518   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:12519   if v_order.status <> 'delivered' then return jsonb_build_object('ok', false, 'reason', 'not_delivered'); end if;
S:12520   if p_action = 'accept' then
S:12523   elsif p_action = 'revision' then
S:12524     if coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
S:28187 GRANT ALL ON FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text) TO anon;
S:28188 GRANT ALL ON FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text) TO authenticated;
S:28189 GRANT ALL ON FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text) TO service_role;
```

## public.fn_vendor_set_featured — S:12539

```sql
S:12539 CREATE FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean) RETURNS jsonb
S:12540     LANGUAGE plpgsql SECURITY DEFINER
S:12541     SET search_path TO 'public'
S:12542     AS $$
S:12543 declare v_vendor uuid := public.own_vendor_id(); v_slots integer; v_used integer;
S:12547   if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:12548   if not exists (select 1 from public.products where id = p_product_id and vendor_id = v_vendor
S:12552   if p_on then
S:12556     if v_used >= v_slots then
S:28196 REVOKE ALL ON FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean) FROM PUBLIC;
S:28197 GRANT ALL ON FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean) TO authenticated;
S:28198 GRANT ALL ON FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean) TO service_role;
```

## public.fn_vendor_set_fulfillment — S:12570

```sql
S:12570 CREATE FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS jsonb
S:12571     LANGUAGE plpgsql SECURITY DEFINER
S:12572     SET search_path TO 'public'
S:12573     AS $$
S:12582   if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
S:12583   if v_group.vendor_id <> public.own_vendor_id() then
S:12584     return jsonb_build_object('ok', false, 'reason', 'forbidden');
S:12588   if v_group.status in ('delivered','cancelled') then
S:12591   if v_order.status = 'pending_payment' then
S:12595   if v_group.shipping_mode = 'vendor'
S:12598     if v_group.vendor_ship_status = 'pending_admin' then
S:12605   if not (
S:12620   values (v_group.order_id, p_group_id, p_status, left(coalesce(p_note, ''), 500), auth.uid());
S:12623   if p_status = 'handed_to_carrier' then
S:12625     if not coalesce((v_res->>'ok')::boolean, false) then
S:28205 REVOKE ALL ON FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text) FROM PUBLIC;
S:28206 GRANT ALL ON FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text) TO authenticated;
S:28207 GRANT ALL ON FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text) TO service_role;
```

## public.fn_vendor_set_team_listing — S:12637

```sql
S:12637 CREATE FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean) RETURNS jsonb
S:12638     LANGUAGE plpgsql SECURITY DEFINER
S:12639     SET search_path TO 'public'
S:12640     AS $$
S:12644   select * into v from public.vendors where owner_id = auth.uid();
S:12645   if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
S:12646   if not public.fn_vendor_team_owned(v.owner_id) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
S:28214 REVOKE ALL ON FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean) FROM PUBLIC;
S:28215 GRANT ALL ON FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean) TO authenticated;
S:28216 GRANT ALL ON FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean) TO service_role;
```

## public.fn_vendor_shipping_blocked — S:12662

```sql
S:12662 CREATE FUNCTION public.fn_vendor_shipping_blocked(p_category uuid) RETURNS boolean
S:12663     LANGUAGE sql STABLE SECURITY DEFINER
S:12664     SET search_path TO 'public'
S:12665     AS $$
S:28223 GRANT ALL ON FUNCTION public.fn_vendor_shipping_blocked(p_category uuid) TO anon;
S:28224 GRANT ALL ON FUNCTION public.fn_vendor_shipping_blocked(p_category uuid) TO authenticated;
S:28225 GRANT ALL ON FUNCTION public.fn_vendor_shipping_blocked(p_category uuid) TO service_role;
```

## public.fn_vendor_slug — S:12677

```sql
S:12677 CREATE FUNCTION public.fn_vendor_slug(p_base text) RETURNS text
S:12678     LANGUAGE plpgsql SECURITY DEFINER
S:12679     SET search_path TO 'public'
S:12680     AS $$
S:12689     if not exists (select 1 from public.vendors where slug = v_candidate) then
S:28232 GRANT ALL ON FUNCTION public.fn_vendor_slug(p_base text) TO anon;
S:28233 GRANT ALL ON FUNCTION public.fn_vendor_slug(p_base text) TO authenticated;
S:28234 GRANT ALL ON FUNCTION public.fn_vendor_slug(p_base text) TO service_role;
```

## public.fn_vendor_status_history — S:12702

```sql
S:12702 CREATE FUNCTION public.fn_vendor_status_history() RETURNS trigger
S:12703     LANGUAGE plpgsql SECURITY DEFINER
S:12704     SET search_path TO 'public'
S:12705     AS $$
S:12707   if new.status is distinct from old.status then
S:12710             case new.status when 'suspended' then new.suspension_reason when 'rejected' then new.rejection_reason end, auth.uid());
S:12712   if new.verification_status is distinct from old.verification_status then
S:12714     values (new.id, 'verification', old.verification_status, new.verification_status, new.verification_note, auth.uid());
S:28241 REVOKE ALL ON FUNCTION public.fn_vendor_status_history() FROM PUBLIC;
S:28242 GRANT ALL ON FUNCTION public.fn_vendor_status_history() TO service_role;
```

## public.fn_vendor_team_owned — S:12725

```sql
S:12725 CREATE FUNCTION public.fn_vendor_team_owned(p_owner uuid) RETURNS boolean
S:12726     LANGUAGE sql STABLE SECURITY DEFINER
S:12727     SET search_path TO 'public'
S:12728     AS $$
S:28249 REVOKE ALL ON FUNCTION public.fn_vendor_team_owned(p_owner uuid) FROM PUBLIC;
S:28250 GRANT ALL ON FUNCTION public.fn_vendor_team_owned(p_owner uuid) TO service_role;
```

## public.fn_vendor_terms_acceptance — S:12737

```sql
S:12737 CREATE FUNCTION public.fn_vendor_terms_acceptance() RETURNS trigger
S:12738     LANGUAGE plpgsql SECURITY DEFINER
S:12739     SET search_path TO 'public'
S:12740     AS $$
S:12743   if new.terms_accepted_at is null or new.terms_version is null then return new; end if;
S:12744   if tg_op = 'UPDATE' and new.terms_accepted_at is not distinct from old.terms_accepted_at
S:12749   if v_doc is null then return new; end if;
S:28257 REVOKE ALL ON FUNCTION public.fn_vendor_terms_acceptance() FROM PUBLIC;
S:28258 GRANT ALL ON FUNCTION public.fn_vendor_terms_acceptance() TO service_role;
```

## public.fn_vendor_wallet_view — S:12762

```sql
S:12762 CREATE FUNCTION public.fn_vendor_wallet_view() RETURNS jsonb
S:12763     LANGUAGE plpgsql STABLE SECURITY DEFINER
S:12764     SET search_path TO 'public'
S:12765     AS $$
S:12767   v_vendor uuid := public.own_vendor_id();
S:12774   if not found then
S:28265 REVOKE ALL ON FUNCTION public.fn_vendor_wallet_view() FROM PUBLIC;
S:28266 GRANT ALL ON FUNCTION public.fn_vendor_wallet_view() TO authenticated;
S:28267 GRANT ALL ON FUNCTION public.fn_vendor_wallet_view() TO service_role;
```

## public.fn_viewer_context — S:12818

```sql
S:12818 CREATE FUNCTION public.fn_viewer_context() RETURNS jsonb
S:12819     LANGUAGE sql STABLE
S:12820     SET search_path TO 'public'
S:12821     AS $$
S:12825      where id = auth.uid()
S:12838      where v.owner_id = auth.uid()
S:12847     'unread', (select count(*)::int from public.notifications n where n.user_id = auth.uid() and n.read_at is null)
S:28274 REVOKE ALL ON FUNCTION public.fn_viewer_context() FROM PUBLIC;
S:28275 GRANT ALL ON FUNCTION public.fn_viewer_context() TO authenticated;
S:28276 GRANT ALL ON FUNCTION public.fn_viewer_context() TO service_role;
```

## public.fn_wallet_apply_tx — S:12856

```sql
S:12856 CREATE FUNCTION public.fn_wallet_apply_tx() RETURNS trigger
S:12857     LANGUAGE plpgsql SECURITY DEFINER
S:12858     SET search_path TO 'public'
S:12859     AS $$
S:12865   if new.type in ('earning', 'commission') then
S:28283 GRANT ALL ON FUNCTION public.fn_wallet_apply_tx() TO anon;
S:28284 GRANT ALL ON FUNCTION public.fn_wallet_apply_tx() TO authenticated;
S:28285 GRANT ALL ON FUNCTION public.fn_wallet_apply_tx() TO service_role;
```

## public.fn_wallet_expire_gifts — S:12880

```sql
S:12880 CREATE FUNCTION public.fn_wallet_expire_gifts() RETURNS jsonb
S:12881     LANGUAGE plpgsql SECURITY DEFINER
S:12882     SET search_path TO 'public'
S:12883     AS $$
S:28292 REVOKE ALL ON FUNCTION public.fn_wallet_expire_gifts() FROM PUBLIC;
S:28293 GRANT ALL ON FUNCTION public.fn_wallet_expire_gifts() TO service_role;
```

## public.fn_wallet_expire_gifts_for — S:12917

```sql
S:12917 CREATE FUNCTION public.fn_wallet_expire_gifts_for(p_user uuid) RETURNS integer
S:12918     LANGUAGE plpgsql SECURITY DEFINER
S:12919     SET search_path TO 'public'
S:12920     AS $$
S:12924   if exists (select 1 from public.customer_wallet_gifts
S:12933     if r.remaining_piastres > 0 then
S:28300 REVOKE ALL ON FUNCTION public.fn_wallet_expire_gifts_for(p_user uuid) FROM PUBLIC;
S:28301 GRANT ALL ON FUNCTION public.fn_wallet_expire_gifts_for(p_user uuid) TO service_role;
```

## public.fn_wallet_post — S:12950

```sql
S:12950 CREATE FUNCTION public.fn_wallet_post(p_user uuid, p_bucket text, p_type text, p_amount bigint, p_reference text, p_reason text DEFAULT NULL::text, p_order_id uuid DEFAULT NULL::uuid, p_refund_request_id uuid DEFAULT NULL::uuid, p_gift_id uuid DEFAULT NULL::uuid, p_meta jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
S:12951     LANGUAGE plpgsql SECURITY DEFINER
S:12952     SET search_path TO 'public'
S:12953     AS $$
S:12956   if p_user is null or p_bucket not in ('refund', 'gift')
S:12962   if p_amount is null or p_amount = 0 or coalesce(trim(p_reference), '') = '' then
S:12966   if p_order_id is not null and p_type in ('refund_credit', 'exchange_credit', 'cancel_credit')
S:12973   if v_tx is not null then
S:12980       coalesce(p_meta, '{}'::jsonb), auth.uid())
S:28308 REVOKE ALL ON FUNCTION public.fn_wallet_post(p_user uuid, p_bucket text, p_type text, p_amount bigint, p_reference text, p_reason text, p_order_id uuid, p_refund_request_id uuid, p_gift_id uuid, p_meta jsonb) FROM PUBLIC;
S:28309 GRANT ALL ON FUNCTION public.fn_wallet_post(p_user uuid, p_bucket text, p_type text, p_amount bigint, p_reference text, p_reason text, p_order_id uuid, p_refund_request_id uuid, p_gift_id uuid, p_meta jsonb) TO service_role;
```

## public.fn_wallet_restore — S:12992

```sql
S:12992 CREATE FUNCTION public.fn_wallet_restore(p_order_id uuid, p_reason text) RETURNS jsonb
S:12993     LANGUAGE plpgsql SECURITY DEFINER
S:12994     SET search_path TO 'public'
S:12995     AS $$
S:12999   if p_order_id is null then
S:13004   if v_ex is not null then
S:13012     if exists (select 1 from public.customer_wallet_transactions t
S:13023     if r.bucket = 'gift' then
S:13042   if v_ex is not null and v_rq.logistics_status = 'awaiting_return' then
S:13047     if v_amt > 0 then
S:13051       if not coalesce((v_res->>'ok')::boolean, false) then
S:13052         raise exception 'wallet_failed' using errcode = 'P0001';
S:13054       if v_res ? 'tx_id' and not (v_res ? 'duplicate') then
S:28316 REVOKE ALL ON FUNCTION public.fn_wallet_restore(p_order_id uuid, p_reason text) FROM PUBLIC;
S:28317 GRANT ALL ON FUNCTION public.fn_wallet_restore(p_order_id uuid, p_reason text) TO service_role;
```

## public.fn_wallet_spend — S:13068

```sql
S:13068 CREATE FUNCTION public.fn_wallet_spend(p_user uuid, p_amount bigint, p_order_id uuid, p_reference text) RETURNS jsonb
S:13069     LANGUAGE plpgsql SECURITY DEFINER
S:13070     SET search_path TO 'public'
S:13071     AS $$
S:13080   if p_user is null or p_amount is null or p_amount <= 0
S:13088   if v_wallet.refund_piastres + v_wallet.gift_piastres < p_amount then
S:13112   if v_gift_total > 0 then
S:13116   if v_left > 0 then
S:28324 REVOKE ALL ON FUNCTION public.fn_wallet_spend(p_user uuid, p_amount bigint, p_order_id uuid, p_reference text) FROM PUBLIC;
S:28325 GRANT ALL ON FUNCTION public.fn_wallet_spend(p_user uuid, p_amount bigint, p_order_id uuid, p_reference text) TO service_role;
```

## public.fn_wishlist_toggle — S:13129

```sql
S:13129 CREATE FUNCTION public.fn_wishlist_toggle(p_product_id uuid) RETURNS jsonb
S:13130     LANGUAGE plpgsql SECURITY DEFINER
S:13131     SET search_path TO 'public'
S:13132     AS $$
S:13135   if auth.uid() is null then
S:13136     raise exception 'not_authenticated' using errcode = '42501';
S:13138   if not public.product_is_public(p_product_id) then
S:13139     raise exception 'product_unavailable' using errcode = 'P0002';
S:13141   if exists (select 1 from public.wishlist_items where user_id = auth.uid() and product_id = p_product_id) then
S:13142     delete from public.wishlist_items where user_id = auth.uid() and product_id = p_product_id;
S:13145     insert into public.wishlist_items (user_id, product_id) values (auth.uid(), p_product_id)
S:28332 REVOKE ALL ON FUNCTION public.fn_wishlist_toggle(p_product_id uuid) FROM PUBLIC;
S:28333 GRANT ALL ON FUNCTION public.fn_wishlist_toggle(p_product_id uuid) TO authenticated;
S:28334 GRANT ALL ON FUNCTION public.fn_wishlist_toggle(p_product_id uuid) TO service_role;
```

## public.handle_new_user — S:13157

```sql
S:13157 CREATE FUNCTION public.handle_new_user() RETURNS trigger
S:13158     LANGUAGE plpgsql SECURITY DEFINER
S:13159     SET search_path TO 'public'
S:13160     AS $$
S:13165   if v_phone is not null then
S:13171     if exists (select 1 from public.profiles p where p.phone = v_phone and p.id <> new.id) then
S:13190   if v_doc.id is not null and new.raw_user_meta_data ->> 'terms_version' = v_doc.version then
S:28341 GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
S:28342 GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
S:28343 GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;
```

## public.handle_user_email_change — S:13205

```sql
S:13205 CREATE FUNCTION public.handle_user_email_change() RETURNS trigger
S:13206     LANGUAGE plpgsql SECURITY DEFINER
S:13207     SET search_path TO 'public'
S:13208     AS $$
S:28350 GRANT ALL ON FUNCTION public.handle_user_email_change() TO anon;
S:28351 GRANT ALL ON FUNCTION public.handle_user_email_change() TO authenticated;
S:28352 GRANT ALL ON FUNCTION public.handle_user_email_change() TO service_role;
```

## public.has_any_settings — S:13223

```sql
S:13223 CREATE FUNCTION public.has_any_settings() RETURNS boolean
S:13224     LANGUAGE sql STABLE SECURITY DEFINER
S:13225     SET search_path TO 'public'
S:13226     AS $$
S:13227   select public.has_permission('settings.general') or public.has_permission('settings.sections')
S:13228       or public.has_permission('settings.documents') or public.has_permission('settings.email_templates')
S:13229       or public.has_permission('settings.manage');
S:28359 GRANT ALL ON FUNCTION public.has_any_settings() TO anon;
S:28360 GRANT ALL ON FUNCTION public.has_any_settings() TO authenticated;
S:28361 GRANT ALL ON FUNCTION public.has_any_settings() TO service_role;
```

## public.has_catalog — S:13237

```sql
S:13237 CREATE FUNCTION public.has_catalog(p_area text) RETURNS boolean
S:13238     LANGUAGE sql STABLE SECURITY DEFINER
S:13239     SET search_path TO 'public'
S:13240     AS $$
S:13241   select public.has_permission('catalog.' || p_area) or public.has_permission('catalog.manage');
S:28368 GRANT ALL ON FUNCTION public.has_catalog(p_area text) TO anon;
S:28369 GRANT ALL ON FUNCTION public.has_catalog(p_area text) TO authenticated;
S:28370 GRANT ALL ON FUNCTION public.has_catalog(p_area text) TO service_role;
```

## public.has_permission — S:13249

```sql
S:13249 CREATE FUNCTION public.has_permission(p_permission text) RETURNS boolean
S:13250     LANGUAGE sql STABLE SECURITY DEFINER
S:13251     SET search_path TO 'public'
S:13252     AS $$
S:13265     where p.id = auth.uid()), false);
S:28377 GRANT ALL ON FUNCTION public.has_permission(p_permission text) TO anon;
S:28378 GRANT ALL ON FUNCTION public.has_permission(p_permission text) TO authenticated;
S:28379 GRANT ALL ON FUNCTION public.has_permission(p_permission text) TO service_role;
```

## public.is_admin — S:13273

```sql
S:13273 CREATE FUNCTION public.is_admin() RETURNS boolean
S:13274     LANGUAGE sql STABLE SECURITY DEFINER
S:13275     SET search_path TO 'public'
S:13276     AS $$
S:13277   select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false);
S:28386 GRANT ALL ON FUNCTION public.is_admin() TO anon;
S:28387 GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
S:28388 GRANT ALL ON FUNCTION public.is_admin() TO service_role;
```

## public.is_public_setting — S:13285

```sql
S:13285 CREATE FUNCTION public.is_public_setting(p_key text) RETURNS boolean
S:13286     LANGUAGE sql STABLE
S:13287     AS $$
S:13288   select p_key in ('site.general', 'settings.design', 'media', 'site.social', 'site.contact');
S:28395 GRANT ALL ON FUNCTION public.is_public_setting(p_key text) TO anon;
S:28396 GRANT ALL ON FUNCTION public.is_public_setting(p_key text) TO authenticated;
S:28397 GRANT ALL ON FUNCTION public.is_public_setting(p_key text) TO service_role;
```

## public.option_label_ar — S:13296

```sql
S:13296 CREATE FUNCTION public.option_label_ar(public.order_items) RETURNS text
S:13297     LANGUAGE sql STABLE
S:13298     AS $_$ select public.fn_option_key_label($1.option_key, 'ar') $_$;
S:28404 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO anon;
S:28405 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO authenticated;
S:28406 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO service_role;
S:28413 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO anon;
S:28414 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO authenticated;
S:28415 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO service_role;
```

## public.option_label_ar — S:13305

```sql
S:13305 CREATE FUNCTION public.option_label_ar(public.variants) RETURNS text
S:13306     LANGUAGE sql STABLE
S:13307     AS $_$ select public.fn_option_key_label($1.option_key, 'ar') $_$;
S:28404 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO anon;
S:28405 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO authenticated;
S:28406 GRANT ALL ON FUNCTION public.option_label_ar(public.order_items) TO service_role;
S:28413 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO anon;
S:28414 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO authenticated;
S:28415 GRANT ALL ON FUNCTION public.option_label_ar(public.variants) TO service_role;
```

## public.option_label_en — S:13314

```sql
S:13314 CREATE FUNCTION public.option_label_en(public.order_items) RETURNS text
S:13315     LANGUAGE sql STABLE
S:13316     AS $_$ select public.fn_option_key_label($1.option_key, 'en') $_$;
S:28422 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO anon;
S:28423 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO authenticated;
S:28424 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO service_role;
S:28431 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO anon;
S:28432 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO authenticated;
S:28433 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO service_role;
```

## public.option_label_en — S:13323

```sql
S:13323 CREATE FUNCTION public.option_label_en(public.variants) RETURNS text
S:13324     LANGUAGE sql STABLE
S:13325     AS $_$ select public.fn_option_key_label($1.option_key, 'en') $_$;
S:28422 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO anon;
S:28423 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO authenticated;
S:28424 GRANT ALL ON FUNCTION public.option_label_en(public.order_items) TO service_role;
S:28431 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO anon;
S:28432 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO authenticated;
S:28433 GRANT ALL ON FUNCTION public.option_label_en(public.variants) TO service_role;
```

## public.own_vendor_id — S:13332

```sql
S:13332 CREATE FUNCTION public.own_vendor_id() RETURNS uuid
S:13333     LANGUAGE sql STABLE SECURITY DEFINER
S:13334     SET search_path TO 'public'
S:13335     AS $$
S:13336   select id from public.vendors where owner_id = auth.uid();
S:28440 GRANT ALL ON FUNCTION public.own_vendor_id() TO anon;
S:28441 GRANT ALL ON FUNCTION public.own_vendor_id() TO authenticated;
S:28442 GRANT ALL ON FUNCTION public.own_vendor_id() TO service_role;
```

## public.product_is_public — S:13344

```sql
S:13344 CREATE FUNCTION public.product_is_public(p_product_id uuid) RETURNS boolean
S:13345     LANGUAGE sql STABLE SECURITY DEFINER
S:13346     SET search_path TO 'public'
S:13347     AS $$
S:28449 GRANT ALL ON FUNCTION public.product_is_public(p_product_id uuid) TO anon;
S:28450 GRANT ALL ON FUNCTION public.product_is_public(p_product_id uuid) TO authenticated;
S:28451 GRANT ALL ON FUNCTION public.product_is_public(p_product_id uuid) TO service_role;
```

## public.product_owned_or_admin — S:13365

```sql
S:13365 CREATE FUNCTION public.product_owned_or_admin(p_product_id uuid) RETURNS boolean
S:13366     LANGUAGE sql STABLE SECURITY DEFINER
S:13367     SET search_path TO 'public'
S:13368     AS $$
S:13372       and (v.owner_id = auth.uid() or public.has_permission('products.edit'))
S:28458 GRANT ALL ON FUNCTION public.product_owned_or_admin(p_product_id uuid) TO anon;
S:28459 GRANT ALL ON FUNCTION public.product_owned_or_admin(p_product_id uuid) TO authenticated;
S:28460 GRANT ALL ON FUNCTION public.product_owned_or_admin(p_product_id uuid) TO service_role;
```

## public.settings_before_write — S:13381

```sql
S:13381 CREATE FUNCTION public.settings_before_write() RETURNS trigger
S:13382     LANGUAGE plpgsql SECURITY DEFINER
S:13383     SET search_path TO 'public'
S:13384     AS $$
S:13387   new.updated_by := auth.uid();
S:28467 GRANT ALL ON FUNCTION public.settings_before_write() TO anon;
S:28468 GRANT ALL ON FUNCTION public.settings_before_write() TO authenticated;
S:28469 GRANT ALL ON FUNCTION public.settings_before_write() TO service_role;
```

## public.touch_updated_at — S:13396

```sql
S:13396 CREATE FUNCTION public.touch_updated_at() RETURNS trigger
S:13397     LANGUAGE plpgsql
S:13398     AS $$
S:13399 begin
S:28476 GRANT ALL ON FUNCTION public.touch_updated_at() TO anon;
S:28477 GRANT ALL ON FUNCTION public.touch_updated_at() TO authenticated;
S:28478 GRANT ALL ON FUNCTION public.touch_updated_at() TO service_role;
```

## public.vendor_can_sell — S:13409

```sql
S:13409 CREATE FUNCTION public.vendor_can_sell(p_vendor_id uuid) RETURNS boolean
S:13410     LANGUAGE sql STABLE SECURITY DEFINER
S:13411     SET search_path TO 'public'
S:13412     AS $$
S:28485 GRANT ALL ON FUNCTION public.vendor_can_sell(p_vendor_id uuid) TO anon;
S:28486 GRANT ALL ON FUNCTION public.vendor_can_sell(p_vendor_id uuid) TO authenticated;
S:28487 GRANT ALL ON FUNCTION public.vendor_can_sell(p_vendor_id uuid) TO service_role;
```

## storage.allow_any_operation — S:13426

```sql
S:13426 CREATE FUNCTION storage.allow_any_operation(expected_operations text[]) RETURNS boolean
S:13427     LANGUAGE sql STABLE
S:13428     AS $$
S:13429   WITH current_operation AS (
```

## storage.allow_only_operation — S:13457

```sql
S:13457 CREATE FUNCTION storage.allow_only_operation(expected_operation text) RETURNS boolean
S:13458     LANGUAGE sql STABLE
S:13459     AS $$
S:13460   WITH current_operation AS (
```

## storage.can_insert_object — S:13487

```sql
S:13487 CREATE FUNCTION storage.can_insert_object(bucketid text, name text, owner uuid, metadata jsonb) RETURNS void
S:13488     LANGUAGE plpgsql
S:13489     AS $$
S:13490 BEGIN
```

## storage.enforce_bucket_lifecycle_service_role — S:13504

```sql
S:13504 CREATE FUNCTION storage.enforce_bucket_lifecycle_service_role() RETURNS trigger
S:13505     LANGUAGE plpgsql
S:13506     SET search_path TO 'pg_catalog'
S:13507     AS $$
S:13509   IF current_user::text IS DISTINCT FROM TG_ARGV[0]
S:13517     RAISE EXCEPTION 'bucket control columns may only be changed by the configured storage service role'
```

## storage.enforce_bucket_name_length — S:13533

```sql
S:13533 CREATE FUNCTION storage.enforce_bucket_name_length() RETURNS trigger
S:13534     LANGUAGE plpgsql
S:13535     AS $$
S:13536 begin
S:13537     if length(new.name) > 100 then
S:13538         raise exception 'bucket name "%" is too long (% characters). Max is 100.', new.name, length(new.name);
```

## storage.enforce_versioning_status_transition — S:13549

```sql
S:13549 CREATE FUNCTION storage.enforce_versioning_status_transition() RETURNS trigger
S:13550     LANGUAGE plpgsql
S:13551     AS $$
S:13552 BEGIN
S:13553     IF NEW.versioning_status = OLD.versioning_status THEN
S:13557     IF NEW.versioning_status = 'DISABLED' OR
S:13559         RAISE EXCEPTION 'Cannot transition bucket versioning status from % to %',
```

## storage.extension — S:13572

```sql
S:13572 CREATE FUNCTION storage.extension(name text) RETURNS text
S:13573     LANGUAGE plpgsql IMMUTABLE
S:13574     AS $$
S:13575 DECLARE
```

## storage.filename — S:13593

```sql
S:13593 CREATE FUNCTION storage.filename(name text) RETURNS text
S:13594     LANGUAGE plpgsql IMMUTABLE
S:13595     AS $$
S:13596 DECLARE
```

## storage.foldername — S:13609

```sql
S:13609 CREATE FUNCTION storage.foldername(name text) RETURNS text[]
S:13610     LANGUAGE plpgsql IMMUTABLE
S:13611     AS $$
S:13612 DECLARE
```

## storage.get_common_prefix — S:13627

```sql
S:13627 CREATE FUNCTION storage.get_common_prefix(p_key text, p_prefix text, p_delimiter text) RETURNS text
S:13628     LANGUAGE sql IMMUTABLE
S:13629     AS $$
S:13630 SELECT CASE
```

## storage.get_size_by_bucket — S:13648

```sql
S:13648 CREATE FUNCTION storage.get_size_by_bucket(noncurrent_versions text DEFAULT 'include'::text, delete_markers text DEFAULT 'include'::text) RETURNS TABLE(size bigint, bucket_id text)
S:13649     LANGUAGE plpgsql STABLE
S:13650     AS $$
S:13651 BEGIN
S:13653     -- bare NOT IN check silently leaves an explicit NULL argument unreset.
S:13656     IF noncurrent_versions NOT IN ('exclude', 'only', 'include') THEN
S:13659     IF delete_markers NOT IN ('exclude', 'only', 'include') THEN
```

## storage.list_multipart_uploads_with_delimiter — S:13679

```sql
S:13679 CREATE FUNCTION storage.list_multipart_uploads_with_delimiter(bucket_id text, prefix_param text, delimiter_param text, max_keys integer DEFAULT 100, next_key_token text DEFAULT ''::text, next_upload_token text DEFAULT ''::text, raw_prefix_param text DEFAULT NULL::text) RETURNS TABLE(key text, id text, created_at timestamp with time zone)
S:13680     LANGUAGE sql STABLE
S:13681     AS $_$
S:13682 WITH candidates AS (
```

## storage.list_objects_with_delimiter — S:13743

```sql
S:13743 CREATE FUNCTION storage.list_objects_with_delimiter(_bucket_id text, prefix_param text, delimiter_param text, max_keys integer DEFAULT 100, start_after text DEFAULT ''::text, next_token text DEFAULT ''::text, sort_order text DEFAULT 'asc'::text, noncurrent_versions text DEFAULT 'exclude'::text, delete_markers text DEFAULT 'exclude'::text, next_token_archived_at timestamp with time zone DEFAULT NULL::timestamp with time zone, next_token_version text DEFAULT ''::text) RETURNS TABLE(name text, id uuid, metadata jsonb, updated_at timestamp with time zone, created_at timestamp with time zone, last_accessed_at timestamp with time zone, version text, archived_at timestamp with time zone, is_delete_marker boolean, is_versioned boolean)
S:13744     LANGUAGE plpgsql STABLE
S:13745     AS $_$
S:13746 DECLARE
S:13800     -- bare NOT IN check silently leaves an explicit NULL argument unreset.
S:13803     IF noncurrent_versions NOT IN ('exclude', 'only', 'include') THEN
S:13806     IF delete_markers NOT IN ('exclude', 'only', 'include') THEN
S:13814     IF noncurrent_versions = 'exclude' THEN
S:13816     ELSIF noncurrent_versions = 'only' THEN
S:13819     IF delete_markers = 'exclude' THEN
S:13821     ELSIF delete_markers = 'only' THEN
S:13826     IF v_prefix = '' THEN
S:13833     IF v_start <> '' AND v_upper_bound IS NOT NULL THEN
S:13834         IF v_is_asc THEN
S:13835             IF v_start COLLATE "C" < v_prefix COLLATE "C" THEN
S:13837             ELSIF v_start COLLATE "C" >= v_upper_bound COLLATE "C" THEN
S:13841             IF v_start COLLATE "C" < v_prefix COLLATE "C" THEN
S:13843             ELSIF v_start COLLATE "C" >= v_upper_bound COLLATE "C" THEN
S:13853     IF v_is_asc THEN
S:13857         IF v_upper_bound IS NOT NULL THEN
S:13866         IF v_prefix <> '' THEN
S:13885     IF v_multi_row THEN
S:13988     IF delete_markers = 'only' THEN
S:13991         IF NOT v_multi_row THEN
S:14000     IF v_start = '' THEN
S:14001         IF v_is_asc THEN
S:14017             IF v_next_seek IS NOT NULL THEN
S:14030         IF v_cursor_is_folder THEN
S:14036             IF v_is_asc THEN
S:14048             IF v_multi_row THEN
S:14053             ELSIF v_is_asc THEN
S:14092         IF delete_markers = 'only' THEN
S:14101         ELSIF v_multi_row THEN
S:14102             IF v_is_asc THEN
S:14103                 IF v_upper_bound IS NOT NULL THEN
S:14152                 IF v_upper_bound IS NOT NULL THEN
S:14204             IF v_is_asc THEN
S:14205                 IF v_next_seek_strict AND v_upper_bound IS NOT NULL THEN
S:14214                 ELSIF v_next_seek_strict THEN
S:14222                 ELSIF v_upper_bound IS NOT NULL THEN
S:14241                 IF v_upper_bound IS NOT NULL THEN
S:14264         -- STEP 2: Check if this is a FOLDER or FILE
S:14267         IF v_common_prefix IS NOT NULL THEN
S:14283             IF v_is_asc THEN
S:14303                 IF v_common_prefix IS NOT NULL THEN
S:14336                 IF v_multi_row THEN
S:14341                 ELSIF v_is_asc THEN
S:14357         IF v_count = v_previous_count
S:14361             RAISE EXCEPTION 'storage.list_objects_with_delimiter made no progress at seek (%, %, %)',
```

## storage.operation — S:14373

```sql
S:14373 CREATE FUNCTION storage.operation() RETURNS text
S:14374     LANGUAGE plpgsql STABLE
S:14375     AS $$
S:14376 BEGIN
```

## storage.protect_bucket_control_columns — S:14386

```sql
S:14386 CREATE FUNCTION storage.protect_bucket_control_columns() RETURNS trigger
S:14387     LANGUAGE plpgsql
S:14388     SET search_path TO 'pg_catalog'
S:14389     AS $$
S:14393   IF TG_OP = 'INSERT' THEN
S:14394     IF NEW.lifecycle_configuration IS NOT NULL
S:14396       IF NOT pg_has_role(current_user, TG_ARGV[0], 'MEMBER') THEN
S:14397         RAISE EXCEPTION 'only members of the configured storage service role may insert lifecycle policy state'
S:14413   IF NOT configuration_changed THEN
S:14417   IF NEW.type IS DISTINCT FROM 'STANDARD' THEN
S:14418     RAISE EXCEPTION 'bucket versioning and lifecycle controls require a Standard bucket'
S:14422   IF NEW.lifecycle_configuration IS NULL
S:14427   IF NEW.lifecycle_configuration IS NULL
S:14431     RAISE EXCEPTION 'a changed lifecycle policy requires a new non-null generation'
```

## storage.protect_delete — S:14444

```sql
S:14444 CREATE FUNCTION storage.protect_delete() RETURNS trigger
S:14445     LANGUAGE plpgsql
S:14446     AS $$
S:14447 BEGIN
S:14448     -- Check if storage.allow_delete_query is set to 'true'
S:14449     IF COALESCE(current_setting('storage.allow_delete_query', true), 'false') != 'true' THEN
S:14450         RAISE EXCEPTION 'Direct deletion from storage tables is not allowed. Use the Storage API instead.'
```

## storage.search — S:14463

```sql
S:14463 CREATE FUNCTION storage.search(prefix text, bucketname text, limits integer DEFAULT 100, levels integer DEFAULT 1, offsets integer DEFAULT 0, search text DEFAULT ''::text, sortcolumn text DEFAULT 'name'::text, sortorder text DEFAULT 'asc'::text, noncurrent_versions text DEFAULT 'exclude'::text, delete_markers text DEFAULT 'exclude'::text) RETURNS TABLE(name text, id uuid, updated_at timestamp with time zone, created_at timestamp with time zone, last_accessed_at timestamp with time zone, metadata jsonb, version text, archived_at timestamp with time zone, is_delete_marker boolean, is_versioned boolean)
S:14464     LANGUAGE plpgsql STABLE
S:14465     AS $_$
S:14466 DECLARE
S:14520     -- bare NOT IN check silently leaves an explicit NULL argument unreset.
S:14523     IF noncurrent_versions NOT IN ('exclude', 'only', 'include') THEN
S:14526     IF delete_markers NOT IN ('exclude', 'only', 'include') THEN
S:14533     IF noncurrent_versions = 'exclude' THEN
S:14535     ELSIF noncurrent_versions = 'only' THEN
S:14538     IF delete_markers = 'exclude' THEN
S:14540     ELSIF delete_markers = 'only' THEN
S:14558     IF v_order_by != 'name' THEN
S:14610     IF v_prefix_lower = '' THEN
S:14612     ELSIF right(v_prefix_lower, 1) = v_delimiter THEN
S:14622     IF v_is_asc THEN
S:14623         IF v_upper_bound IS NOT NULL THEN
S:14643         IF v_upper_bound IS NOT NULL THEN
S:14666     IF delete_markers = 'only' THEN
S:14667         IF v_multi_row THEN
S:14670         ELSIF v_is_asc THEN
S:14711     IF v_is_asc THEN
S:14727         IF v_peek_name IS NOT NULL THEN
S:14750         IF delete_markers = 'only' THEN
S:14759         ELSIF v_multi_row AND v_next_seek_at IS NOT NULL THEN
S:14779             IF v_peek_name IS NULL THEN
S:14780                 IF v_is_asc THEN
S:14790         IF delete_markers != 'only' AND v_peek_name IS NULL AND NOT v_multi_row THEN
S:14791             IF v_is_asc THEN
S:14792                 IF v_next_seek_strict AND v_upper_bound IS NOT NULL THEN
S:14798                 ELSIF v_next_seek_strict THEN
S:14804                 ELSIF v_upper_bound IS NOT NULL THEN
S:14817             ELSIF v_upper_bound IS NOT NULL THEN
S:14830         ELSIF delete_markers != 'only' AND v_peek_name IS NULL AND v_is_asc THEN
S:14831             IF v_next_seek_strict AND v_upper_bound IS NOT NULL THEN
S:14839             ELSIF v_next_seek_strict THEN
S:14847             ELSIF v_upper_bound IS NOT NULL THEN
S:14864         ELSIF delete_markers != 'only' AND v_peek_name IS NULL THEN
S:14865             IF v_upper_bound IS NOT NULL THEN
S:14886         -- If the peek landed on a different key than we were tracking, any
S:14891         IF lower(v_peek_name) IS DISTINCT FROM v_next_seek THEN
S:14903         -- STEP 2: Check if this is a FOLDER or FILE
S:14906         IF v_common_prefix IS NOT NULL THEN
S:14907             -- FOLDER: Handle offset, emit if needed, skip to next folder
S:14908             IF v_skipped < offsets THEN
S:14926             IF v_is_asc THEN
S:14944                 IF v_common_prefix IS NOT NULL THEN
S:14961                 IF v_skipped < offsets THEN
S:14981                 IF v_multi_row THEN
S:14985                 ELSIF v_is_asc THEN
S:15002         IF v_count = v_previous_count
S:15007             RAISE EXCEPTION 'storage.search made no progress at seek (%, %, %)',
```

## storage.search_by_timestamp — S:15019

```sql
S:15019 CREATE FUNCTION storage.search_by_timestamp(p_prefix text, p_bucket_id text, p_limit integer, p_level integer, p_start_after text, p_sort_order text, p_sort_column text, p_sort_column_after text, noncurrent_versions text DEFAULT 'exclude'::text, delete_markers text DEFAULT 'exclude'::text, p_start_after_version text DEFAULT ''::text) RETURNS TABLE(key text, name text, id uuid, updated_at timestamp with time zone, created_at timestamp with time zone, last_accessed_at timestamp with time zone, metadata jsonb, version text, archived_at timestamp with time zone, is_delete_marker boolean, is_versioned boolean)
S:15020     LANGUAGE plpgsql STABLE
S:15021     AS $_$
S:15022 DECLARE
S:15038     -- bare NOT IN check silently leaves an explicit NULL argument unreset.
S:15041     IF noncurrent_versions NOT IN ('exclude', 'only', 'include') THEN
S:15044     IF delete_markers NOT IN ('exclude', 'only', 'include') THEN
S:15057     IF v_sort_order NOT IN ('asc', 'desc') THEN
S:15062     IF v_sort_column NOT IN ('updated_at', 'created_at') THEN
S:15066     IF v_sort_order = 'asc' THEN
```

## storage.search_v2 — S:15191

```sql
S:15191 CREATE FUNCTION storage.search_v2(prefix text, bucket_name text, limits integer DEFAULT 100, levels integer DEFAULT 1, start_after text DEFAULT ''::text, sort_order text DEFAULT 'asc'::text, sort_column text DEFAULT 'name'::text, sort_column_after text DEFAULT ''::text, noncurrent_versions text DEFAULT 'exclude'::text, delete_markers text DEFAULT 'exclude'::text, start_after_archived_at timestamp with time zone DEFAULT NULL::timestamp with time zone, start_after_version text DEFAULT ''::text, start_after_is_continuation boolean DEFAULT false) RETURNS TABLE(key text, name text, id uuid, updated_at timestamp with time zone, created_at timestamp with time zone, last_accessed_at timestamp with time zone, metadata jsonb, version text, archived_at timestamp with time zone, is_delete_marker boolean, is_versioned boolean)
S:15192     LANGUAGE plpgsql STABLE
S:15193     AS $$
S:15194 DECLARE
S:15204     IF v_sort_ord NOT IN ('asc', 'desc') THEN
S:15210     IF v_sort_col NOT IN ('name', 'updated_at', 'created_at') THEN
S:15215     IF v_sort_col = 'name' THEN
```

## storage.update_updated_at_column — S:15260

```sql
S:15260 CREATE FUNCTION storage.update_updated_at_column() RETURNS trigger
S:15261     LANGUAGE plpgsql
S:15262     AS $$
S:15263 BEGIN
```
