terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "= 8.12.0"
    }
  }
}

variable "project" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,29}$", var.project)) && strcontains(var.project, "mybcat")
    error_message = "Expected the approved MyBCAT project."
  }
}

provider "google" {
  project = var.project
}

variable "preview_id" {
  type = string
  validation {
    condition     = can(regex("^dpl_[a-zA-Z0-9]{16,40}$", var.preview_id))
    error_message = "Use one verified Vercel preview deployment ID."
  }
}

resource "google_service_account" "reader" {
  account_id   = "mybcat-pr182-cal-read"
  display_name = "MyBCAT PR 182 calendar reader"
  description  = "Reads the private website QA calendar only. No project roles or private keys."
}

resource "google_iam_workload_identity_pool" "qa" {
  workload_identity_pool_id = "mybcat-web-pr182-qa"
  display_name              = "MyBCAT website PR 182"
  description               = "One protected branch deployment. No production access."
}

resource "google_iam_workload_identity_pool_provider" "vercel" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.qa.workload_identity_pool_id
  workload_identity_pool_provider_id = "vercel-preview"
  display_name                       = "Vercel calendar reader"
  attribute_mapping = {
    "google.subject" = "assertion.deployment_id"
  }
  attribute_condition = join(" && ", [
    "assertion.owner_id == 'team_MARS0BvnvNMvJLHFnm3SP8iB'",
    "assertion.project_id == 'prj_R0iHVn4L3vU6hjlJE7Uvg3Inqkcs'",
    "assertion.environment == 'preview'",
    "assertion.sub == 'owner:mybcat:project:mybcat-new:environment:preview'",
    "assertion.deployment_id == '${var.preview_id}'",
  ])
  oidc {
    issuer_uri        = "https://oidc.vercel.com/mybcat"
    allowed_audiences = ["https://vercel.com/mybcat"]
  }
}

resource "google_service_account_iam_member" "preview" {
  service_account_id = google_service_account.reader.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.qa.name}/subject/${var.preview_id}"
  depends_on         = [google_iam_workload_identity_pool_provider.vercel]
}
