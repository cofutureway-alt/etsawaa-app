import type { ComponentType } from "react";
import { HomeSkeleton } from "./home";
import { SellSkeleton } from "./sell";
import { ProductsSkeleton } from "./products";
import { CategorySkeleton, BrandSkeleton } from "./listing";
import { SearchSkeleton } from "./search";
import { ProductSkeleton } from "./product";
import { StoreSkeleton } from "./store";
import { BundleSkeleton, BundlesSkeleton, PanelBundleSkeleton, PanelBundlesSkeleton } from "./bundles";
import { VendorsSkeleton } from "./vendors";
import { BrandsSkeleton } from "./brands";
import { SiteMapSkeleton } from "./site-map";
import { CartSkeleton } from "./cart";
import { CompareSkeleton } from "./compare";
import { ContactSkeleton } from "./contact";
import { StaticPageSkeleton } from "./static-page";
import { LegalAcceptSkeleton } from "./legal-accept";
import { StaffLinkSkeleton } from "./staff-link";
import { LegalSkeleton } from "./legal";
import { BlogSkeleton } from "./blog";
import { BlogPostSkeleton } from "./blog.$slug";
import { CheckoutSkeleton } from "./checkout";
import { OrderSkeleton } from "./order";
import { OrderTrackSkeleton } from "./order-track";
import { UiPreviewSkeleton } from "./ui-preview";
import { NotFoundSkeleton } from "./not-found";
import { LoginSkeleton } from "./auth/login";
import { RegisterSkeleton } from "./auth/register";
import { ForgotSkeleton } from "./auth/forgot";
import { VerifySkeleton } from "./auth/verify";
import { CompleteSkeleton } from "./auth/complete";
import { PhoneSkeleton } from "./auth/phone";
import { GoogleCallbackSkeleton } from "./auth/google-callback";
import { AccountOverviewSkeleton } from "./account/overview";
import { AccountNotificationsSkeleton } from "./account/notifications";
import { AccountOrdersSkeleton } from "./account/orders";
import { AccountOrderDetailSkeleton } from "./account/order-detail";
import { AccountReturnNewSkeleton } from "./account/return-new";
import { AccountReturnsSkeleton } from "./account/returns";
import { AccountWalletSkeleton } from "./account/wallet";
import { AccountAddressesSkeleton } from "./account/addresses";
import { AccountReviewsSkeleton } from "./account/reviews";
import { AccountWishlistSkeleton } from "./account/wishlist";
import { AccountRecentSkeleton } from "./account/recent";
import { AccountProfileSkeleton } from "./account/profile";
import { VendorOnboardingSkeleton } from "./vendor/onboarding";
import { VendorDashboardSkeleton } from "./vendor/dashboard";
import { VendorMediaSkeleton } from "./vendor/media";
import { VendorProductsSkeleton } from "./vendor/products";
import { VendorProductWizardSkeleton } from "./vendor/product-wizard";
import { VendorStoreSkeleton } from "./vendor/store";
import { VendorOrdersSkeleton } from "./vendor/orders";
import { VendorWalletSkeleton } from "./vendor/wallet";
import { VendorAdsSkeleton } from "./vendor/ads";
import { VendorServicesSkeleton } from "./vendor/services";
import { VendorEventsSkeleton } from "./vendor/events";
import { VendorReviewsSkeleton } from "./vendor/reviews";
import { VendorPrintHistorySkeleton } from "./vendor/print-history";
import { VendorPenaltiesSkeleton } from "./vendor/penalties";
import { VendorReportsSkeleton } from "./vendor/reports";
import { VendorProfileSkeleton } from "./vendor/profile";
import { VendorVerificationSkeleton } from "./vendor/verification";
import { VendorPackagingSkeleton } from "./vendor/packaging";
import { VendorPackagingOrdersSkeleton } from "./vendor/packaging-orders";
import { VendorPackagingOrderSkeleton } from "./vendor/packaging-order";
import { VendorAgreementSkeleton } from "./vendor/agreement";
import { VendorCategoriesSkeleton } from "./vendor/categories";
import { VendorLevelsSkeleton } from "./vendor/levels";
import { AdminDashboardSkeleton } from "./admin/dashboard";
import { AdminUsersSkeleton } from "./admin/users";
import { AdminUserProfileSkeleton } from "./admin/user-profile";
import { AdminSettingsSkeleton } from "./admin/settings";
import { AdminLogsSkeleton } from "./admin/logs";
import { AdminErrorLogsSkeleton } from "./admin/error-logs";
import { AdminBackupsSkeleton } from "./admin/backups";
import { AdminMediaSkeleton } from "./admin/media";
import { AdminMediaSettingsSkeleton } from "./admin/media-settings";
import { AdminCatalogCategoriesSkeleton } from "./admin/catalog-categories";
import { AdminCatalogBrandsSkeleton } from "./admin/catalog-brands";
import { AdminCatalogBrandEditSkeleton } from "./admin/catalog-brand-edit";
import { AdminCatalogTagsSkeleton } from "./admin/catalog-tags";
import { AdminCatalogAttributesSkeleton } from "./admin/catalog-attributes";
import { AdminCatalogSizeTypesSkeleton } from "./admin/catalog-size-types";
import { AdminOrdersSkeleton } from "./admin/orders";
import { AdminProductsSkeleton } from "./admin/products";
import { AdminProductReviewSkeleton } from "./admin/product-review";
import { AdminProductEditSkeleton } from "./admin/product-edit";
import { AdsSkeleton } from "./admin/ads";
import { AdminServicesSkeleton } from "./admin/services";
import { AdminEventsSkeleton } from "./admin/events";
import { AdminEmailTemplatesSkeleton } from "./admin/email-templates";
import { AdminMessagesSkeleton } from "./admin/messages";
import { AdminSettingsSectionsSkeleton } from "./admin/sections";
import { AdminZonesSkeleton } from "./admin/zones";
import { AdminDocumentSettingsSkeleton } from "./admin/document-settings";
import { AdminBlogSkeleton } from "./admin/blog";
import { AdminBannersSkeleton } from "./admin/banners";
import { AdminMegaMenuSkeleton } from "./admin/mega-menu";
import { AdminPagesSkeleton } from "./admin/pages";
import { AdminRolesSkeleton } from "./admin/roles";
import { AdminContactSkeleton } from "./admin/contact";
import { AdminContactThreadSkeleton } from "./admin/contact-thread";
import { AdminProfileSkeleton } from "./admin/profile";
import { AdminPackagingSkeleton } from "./admin/packaging";
import { AdminPackagingOrdersSkeleton } from "./admin/packaging-orders";
import { AdminPackagingOrderSkeleton } from "./admin/packaging-order";
import { AdminLegalSkeleton } from "./admin/legal";
import { AdminVendorsSkeleton } from "./admin/vendors";
import { AdminStoreChangesSkeleton } from "./admin/store-changes";
import { AdminVendorDetailSkeleton } from "./admin/vendor-detail";
import { AdminVendorEditSkeleton } from "./admin/vendor-edit";
import { AdminOrderDetailSkeleton } from "./admin/order-detail";
import { AdminShippingSkeleton } from "./admin/shipping";
import { AdminWithdrawalsSkeleton } from "./admin/withdrawals";
import { AdminReportsSkeleton } from "./admin/reports";
import { AdminRefundsSkeleton } from "./admin/refunds";
import { AdminCustomerWalletsSkeleton } from "./admin/customer-wallets";
import { AdminCustomerWalletDetailSkeleton } from "./admin/customer-wallet-detail";
import { AdminCouponsSkeleton } from "./admin/coupons";
import { AdminReviewsSkeleton } from "./admin/reviews";
import { AdminPenaltiesSkeleton } from "./admin/penalties";
import { AdminLevelsSkeleton } from "./admin/levels";
import { AdminBadgesSkeleton } from "./admin/badges";

/**
 * Route id → page skeleton. Keys are React Router route ids (the route file
 * path without extension, or the custom id where the route config sets one —
 * both spellings are registered for custom-id routes so either resolution
 * wins). RoutePending picks the DEEPEST matched route that has an entry; each
 * route file's HydrateFallback renders the same component.
 */
export const skeletonRegistry: Record<string, ComponentType> = {
  "routes/home": HomeSkeleton,
  "routes/sell": SellSkeleton,
  "routes/products": ProductsSkeleton,
  "routes/category": CategorySkeleton,
  "routes/search": SearchSkeleton,
  "routes/product": ProductSkeleton,
  "routes/store": StoreSkeleton,
  "routes/bundles": BundlesSkeleton,
  "routes/bundle": BundleSkeleton,
  "routes/vendor/bundles": PanelBundlesSkeleton,
  "vendor-bundle-new": PanelBundleSkeleton,
  "vendor-bundle-edit": PanelBundleSkeleton,
  "routes/vendor/bundle-edit": PanelBundleSkeleton,
  "routes/admin/bundles": PanelBundlesSkeleton,
  "admin-bundle-review": PanelBundleSkeleton,
  "routes/admin/bundle-review": PanelBundleSkeleton,
  "routes/vendors": VendorsSkeleton,
  "routes/brands": BrandsSkeleton,
  "routes/brand": BrandSkeleton,
  "routes/site-map": SiteMapSkeleton,
  "routes/cart": CartSkeleton,
  "routes/compare": CompareSkeleton,
  "routes/contact": ContactSkeleton,
  "routes/static-page": StaticPageSkeleton,
  "routes/legal-accept": LegalAcceptSkeleton,
  "routes/staff-link": StaffLinkSkeleton,
  "routes/legal": LegalSkeleton,
  "routes/blog": BlogSkeleton,
  "routes/blog.$slug": BlogPostSkeleton,
  "routes/checkout": CheckoutSkeleton,
  "routes/order": OrderSkeleton,
  "routes/order-track": OrderTrackSkeleton,
  "routes/ui-preview": UiPreviewSkeleton,
  "routes/not-found": NotFoundSkeleton,
  "routes/auth/login": LoginSkeleton,
  "routes/auth/register": RegisterSkeleton,
  "routes/auth/forgot": ForgotSkeleton,
  "routes/auth/verify": VerifySkeleton,
  "routes/auth/complete": CompleteSkeleton,
  "routes/auth/phone": PhoneSkeleton,
  "routes/auth/google-callback": GoogleCallbackSkeleton,
  "routes/account/overview": AccountOverviewSkeleton,
  "routes/account/notifications": AccountNotificationsSkeleton,
  "routes/account/orders": AccountOrdersSkeleton,
  "routes/account/order-detail": AccountOrderDetailSkeleton,
  "routes/account/return-new": AccountReturnNewSkeleton,
  "routes/account/returns": AccountReturnsSkeleton,
  "routes/account/wallet": AccountWalletSkeleton,
  "routes/account/addresses": AccountAddressesSkeleton,
  "routes/account/reviews": AccountReviewsSkeleton,
  "routes/account/wishlist": AccountWishlistSkeleton,
  "routes/account/recent": AccountRecentSkeleton,
  "routes/account/profile": AccountProfileSkeleton,
  "routes/vendor/onboarding": VendorOnboardingSkeleton,
  "routes/vendor/dashboard": VendorDashboardSkeleton,
  "routes/vendor/media": VendorMediaSkeleton,
  "routes/vendor/products": VendorProductsSkeleton,
  "vendor-product-new": VendorProductWizardSkeleton,
  "vendor-product-edit": VendorProductWizardSkeleton,
  "routes/vendor/product-wizard": VendorProductWizardSkeleton,
  "routes/vendor/store": VendorStoreSkeleton,
  "routes/vendor/orders": VendorOrdersSkeleton,
  "routes/vendor/wallet": VendorWalletSkeleton,
  "routes/vendor/ads": VendorAdsSkeleton,
  "vendor-services": VendorServicesSkeleton,
  "routes/vendor/services": VendorServicesSkeleton,
  "routes/vendor/events": VendorEventsSkeleton,
  "routes/vendor/reviews": VendorReviewsSkeleton,
  "routes/vendor/print-history": VendorPrintHistorySkeleton,
  "routes/vendor/penalties": VendorPenaltiesSkeleton,
  "routes/vendor/reports": VendorReportsSkeleton,
  "routes/vendor/profile": VendorProfileSkeleton,
  "routes/vendor/verification": VendorVerificationSkeleton,
  "vendor-packaging": VendorPackagingSkeleton,
  "routes/vendor/packaging": VendorPackagingSkeleton,
  "vendor-packaging-orders": VendorPackagingOrdersSkeleton,
  "routes/vendor/packaging-orders": VendorPackagingOrdersSkeleton,
  "vendor-packaging-order": VendorPackagingOrderSkeleton,
  "routes/vendor/packaging-order": VendorPackagingOrderSkeleton,
  "routes/vendor/agreement": VendorAgreementSkeleton,
  "routes/vendor/categories": VendorCategoriesSkeleton,
  "routes/vendor/levels": VendorLevelsSkeleton,
  "routes/admin/dashboard": AdminDashboardSkeleton,
  "routes/admin/users": AdminUsersSkeleton,
  "admin-user-profile": AdminUserProfileSkeleton,
  "routes/admin/user-profile": AdminUserProfileSkeleton,
  "routes/admin/settings": AdminSettingsSkeleton,
  "routes/admin/logs": AdminLogsSkeleton,
  "routes/admin/error-logs": AdminErrorLogsSkeleton,
  "routes/admin/backups": AdminBackupsSkeleton,
  "routes/admin/media": AdminMediaSkeleton,
  "routes/admin/media-settings": AdminMediaSettingsSkeleton,
  "routes/admin/catalog/categories": AdminCatalogCategoriesSkeleton,
  "routes/admin/catalog/brands": AdminCatalogBrandsSkeleton,
  "routes/admin/catalog/brand-edit": AdminCatalogBrandEditSkeleton,
  "routes/admin/catalog/tags": AdminCatalogTagsSkeleton,
  "routes/admin/catalog/attributes": AdminCatalogAttributesSkeleton,
  "routes/admin/catalog/size-types": AdminCatalogSizeTypesSkeleton,
  "routes/admin/products": AdminProductsSkeleton,
  "admin-product-review": AdminProductReviewSkeleton,
  "routes/admin/product-review": AdminProductReviewSkeleton,
  "admin-product-edit": AdminProductEditSkeleton,
  "routes/admin/product-edit": AdminProductEditSkeleton,
  "routes/admin/vendors": AdminVendorsSkeleton,
  "routes/admin/store-changes": AdminStoreChangesSkeleton,
  "admin-vendor-detail": AdminVendorDetailSkeleton,
  "routes/admin/vendors_.$id": AdminVendorDetailSkeleton,
  "admin-vendor-edit": AdminVendorEditSkeleton,
  "routes/admin/vendors_.$id.edit": AdminVendorEditSkeleton,
  "routes/admin/orders": AdminOrdersSkeleton,
  "routes/admin/order-detail": AdminOrderDetailSkeleton,
  "routes/admin/shipping": AdminShippingSkeleton,
  "routes/admin/withdrawals": AdminWithdrawalsSkeleton,
  "routes/admin/reports": AdminReportsSkeleton,
  "routes/admin/refunds": AdminRefundsSkeleton,
  "routes/admin/customer-wallets": AdminCustomerWalletsSkeleton,
  "admin-customer-wallet": AdminCustomerWalletDetailSkeleton,
  "routes/admin/customer-wallets_.$id": AdminCustomerWalletDetailSkeleton,
  "routes/admin/coupons": AdminCouponsSkeleton,
  "routes/admin/reviews": AdminReviewsSkeleton,
  "routes/admin/penalties": AdminPenaltiesSkeleton,
  "routes/admin/levels": AdminLevelsSkeleton,
  "routes/admin/badges": AdminBadgesSkeleton,
  "routes/admin/ads": AdsSkeleton,
  "admin-services": AdminServicesSkeleton,
  "routes/admin/services": AdminServicesSkeleton,
  "routes/admin/events": AdminEventsSkeleton,
  "routes/admin/email-templates": AdminEmailTemplatesSkeleton,
  "routes/admin/messages": AdminMessagesSkeleton,
  "admin-settings-sections": AdminSettingsSectionsSkeleton,
  "routes/admin/sections": AdminSettingsSectionsSkeleton,
  "routes/admin/zones": AdminZonesSkeleton,
  "routes/admin/document-settings": AdminDocumentSettingsSkeleton,
  "routes/admin/blog": AdminBlogSkeleton,
  "routes/admin/banners": AdminBannersSkeleton,
  "routes/admin/mega-menu": AdminMegaMenuSkeleton,
  "routes/admin/pages": AdminPagesSkeleton,
  "routes/admin/roles": AdminRolesSkeleton,
  "routes/admin/contact": AdminContactSkeleton,
  "admin-contact-thread": AdminContactThreadSkeleton,
  "routes/admin/contact-thread": AdminContactThreadSkeleton,
  "routes/admin/profile": AdminProfileSkeleton,
  "admin-packaging": AdminPackagingSkeleton,
  "routes/admin/packaging": AdminPackagingSkeleton,
  "admin-packaging-orders": AdminPackagingOrdersSkeleton,
  "routes/admin/packaging-orders": AdminPackagingOrdersSkeleton,
  "admin-packaging-order": AdminPackagingOrderSkeleton,
  "routes/admin/packaging-order": AdminPackagingOrderSkeleton,
  "admin-legal": AdminLegalSkeleton,
  "routes/admin/legal": AdminLegalSkeleton,
};

/** The skeleton registered for a route id, if any. */
export function getSkeletonForRouteId(id: string | undefined): ComponentType | undefined {
  return id ? skeletonRegistry[id] : undefined;
}
