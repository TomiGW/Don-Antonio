output "bucket_name" {
  value = oci_objectstorage_bucket.releases.name
}

output "ci_user_ocid" {
  value = oci_identity_user.ci.id
}
