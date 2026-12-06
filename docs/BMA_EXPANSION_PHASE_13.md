# Phase 13: Admin operations

Status: started. Review existing role-scoped policy controls, approval queues, and audit history.
Do not add blanket finance overrides or loosen MFA, approval, CSRF, or audit requirements.

First slice: let operators narrow audit history and its CSV to the same applied date range,
action and record type. Preserve server-side review, permission and export bounds.

Review-queue keyboard shortcuts operate only while that queue has focus, not on unrelated
admin controls. Existing action and reason requirements, role enforcement and API paths
do not change. Phase 14 is out of scope.
