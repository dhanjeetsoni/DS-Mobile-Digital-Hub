# Staff attendance migration verification

The application reads through `load_scoped_store_state` and writes through `save_store_state_scoped`. The attendance migration scopes those staff snapshots to the signed-in profile and merges self-reported shifts without removing legacy records or owner corrections.

On December 10, 2026, the candidate passed the synthetic merge tests and the authenticated owner/two-staff RPC test using an isolated database with the deployed function definitions. A second rehearsal on the connected project ran the candidate migrations and the attendance, repair, purchase, archive and stock checks inside one rolled-back transaction. The fixture removal and rollback were independently checked. These tests use database JWT claims and exercise the RPCs; they do not exercise native password login.

Run `supabase/sql/staff_attendance_scope_candidate_test.sql` and `supabase/sql/attendance_and_service_receipts_rollback_test.sql` inside a transaction against the migrated test project. Production migration history and actual release activation are separate checks.
