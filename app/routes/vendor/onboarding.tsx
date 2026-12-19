import { useMemo } from "react";
import type { Route } from "./+types/onboarding";
import { useTranslation } from "react-i18next";
import { Button, Card, CardBody, Stepper } from "~/components/ui";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import {
  handleOnboardingAction,
  loadOnboardingData,
} from "~/features/vendor/onboarding/server";
import { useOnboarding } from "~/features/vendor/onboarding/useOnboarding";
import { ErrorSummary, WizardShell } from "~/features/vendor/onboarding/step-shell";
import { Step1Store } from "~/features/vendor/onboarding/steps/step1-store";
import { Step2Details } from "~/features/vendor/onboarding/steps/step2-details";
import { Step3Verification } from "~/features/vendor/onboarding/steps/step3-verification";
import { Step4Documents } from "~/features/vendor/onboarding/steps/step4-documents";
import { Step4Terms } from "~/features/vendor/onboarding/steps/step4-terms";
import { idComplete } from "~/features/vendor/id-sides";
import { Step5Review } from "~/features/vendor/onboarding/steps/step5-review";
import { StepDone } from "~/features/vendor/onboarding/steps/step-done";
import { VendorOnboardingSkeleton } from "~/skeletons/vendor/onboarding";

/**
 * /vendor/onboarding — the forced 6-step wizard (V-02..V-09): store, details,
 * ID card (front + back, required), business documents (optional), terms, review.
 * Own full-screen shell (no panel navigation — US-01), autosave + resume,
 * optional verification with a persistent warning, terms + typed signature,
 * review & submit into `fn_vendor_onboard`.
 *
 * Structure: server bodies in ~/features/vendor/onboarding/server.ts, client
 * wizard state in useOnboarding.ts, shared chrome in step-shell.tsx and one
 * file per step in steps/. This module keeps only the route exports.
 */

export async function loader({ request, params }: Route.LoaderArgs) {
  return loadOnboardingData(request, params);
}

export async function action({ request, params }: Route.ActionArgs) {
  return handleOnboardingAction(request, params);
}

const STEP_KEYS = [
  "vendorOnboarding.steps.store",
  "vendorOnboarding.steps.details",
  "vendorOnboarding.steps.verification",
  "vendorOnboarding.steps.documents",
  "vendorOnboarding.steps.terms",
  "vendorOnboarding.steps.review",
] as const;

export default function OnboardingPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const lang = loaderData.lang;
  const vendor = loaderData.vendor;
  const config = loaderData.config;
  const isAr = lang === "ar";

  const wizard = useOnboarding({ vendor, config, hasNationalId: idComplete(loaderData.documents) });

  const vendorId = vendor?.id ?? "";
  const areas = loaderData.areas.filter((a) => a.governorate_id === wizard.form.governorate_id);

  const graceLabel = useMemo(() => {
    if (config.grace_unit === "hours") return t("vendorOnboarding.grace.hours", { count: config.grace_value });
    if (config.grace_unit === "months") return t("vendorOnboarding.grace.months", { count: config.grace_value });
    return t("vendorOnboarding.grace.days", { count: config.grace_value });
  }, [config, t]);

  if (vendor?.status === "declined") {
    return (
      <WizardShell lang={lang}>
        <Card><CardBody className="flex flex-col gap-3">
          <h1 className="text-lg font-black text-danger">{t("stores.declinedTitle")}</h1>
          <p>{t("stores.declinedBody")}</p>
          {vendor.rejection_reason ? <p className="text-sm font-bold text-text"><bdi>{vendor.rejection_reason}</bdi></p> : null}
        </CardBody></Card>
      </WizardShell>
    );
  }

  /* ------------------------------------------------ confirmation screen */
  if (wizard.submitted) {
    return (
      <WizardShell lang={lang}>
        <StepDone lang={lang} direct={false} vendor={vendor} isAr={isAr} />
      </WizardShell>
    );
  }

  return (
    <WizardShell lang={lang}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="text-lg font-black text-text">{t("vendorOnboarding.title")}</h1>
          <p className="text-sm text-text-muted">{t("vendorOnboarding.subtitle")}</p>
        </div>
        {vendor?.status === "rejected" ? (
          <section className="rounded-xl border border-warning bg-warning-soft p-4 text-sm text-warning-strong">
            <h2 className="font-extrabold">{t("stores.returnedTitle")}</h2>
            <p>{t("stores.returnedBody")}</p>
            {vendor.rejection_reason ? <p className="mt-2 font-bold"><bdi>{vendor.rejection_reason}</bdi></p> : null}
          </section>
        ) : null}
        <Stepper steps={STEP_KEYS.map((key) => t(key))} current={wizard.step - 1} label={t("vendorOnboarding.progressLabel")} />

        <div className="flex items-center justify-between text-xs text-text-faint" aria-live="polite">
          <span>
            {t("vendorOnboarding.stepOf", { current: wizard.step, total: STEP_KEYS.length })}
          </span>
          <span>
            {wizard.saving
              ? t("vendorOnboarding.saving")
              : wizard.savedAt
                ? t("vendorOnboarding.savedAt", { time: new Date(wizard.savedAt).toLocaleTimeString(isAr ? "ar-EG-u-nu-latn" : "en-GB") })
                : ""}
          </span>
        </div>

        <ErrorSummary items={wizard.stepErrors} onSelect={wizard.focusError} />

        <Card>
          <CardBody className="flex flex-col gap-4 p-3.5 sm:p-5">
            {wizard.step === 1 ? (
              <Step1Store
                form={wizard.form}
                categories={loaderData.categories}
                media={loaderData.media}
                uid={loaderData.uid}
                supabaseUrl={loaderData.supabaseUrl}
                patch={wizard.patch}
                onSlugChange={wizard.onSlugChange}
              />
            ) : null}

            {wizard.step === 2 ? (
              <Step2Details
                form={wizard.form}
                governorates={loaderData.governorates}
                areas={areas}
                isAr={isAr}
                patch={wizard.patch}
              />
            ) : null}

            {wizard.step === 3 ? (
              <Step3Verification
                vendorId={vendorId}
                config={config}
                documents={loaderData.documents}
                onDocumentUploaded={wizard.handleDocumentUploaded}
              />
            ) : null}

            {wizard.step === 4 ? (
              <Step4Documents
                vendorId={vendorId}
                config={config}
                documents={loaderData.documents}
                graceLabel={graceLabel}
                deadline={new Date(loaderData.documentDeadline).toLocaleDateString(isAr ? "ar-EG" : "en-GB", { dateStyle: "long" })}
                onDocumentUploaded={wizard.handleDocumentUploaded}
              />
            ) : null}

            {wizard.step === 5 ? (
              <Step4Terms
                form={wizard.form}
                config={config}
                isAr={isAr}
                patch={wizard.patch}
              />
            ) : null}

            {wizard.step === 6 ? (
              <Step5Review
                form={wizard.form}
                documents={loaderData.documents}
                graceLabel={graceLabel}
                termsVersion={config.terms_version}
                onEdit={wizard.setStepAndSave}
              />
            ) : null}
          </CardBody>
        </Card>

        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={wizard.step === 1}
            onClick={() => wizard.setStepAndSave(Math.max(wizard.step - 1, 1))}
          >
            {t("common.back")}
          </Button>
          {wizard.step < STEP_KEYS.length ? (
            <Button type="button" onClick={wizard.goNext}>
              {t("common.next")}
            </Button>
          ) : (
            <Button type="button" size="lg" loading={wizard.submitBusy} onClick={wizard.submitAll}>
              {t("vendorOnboarding.submit")}
            </Button>
          )}
        </div>
      </div>
    </WizardShell>
  );
}

/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorOnboardingSkeleton />;
}
