# Privacy Policy — DealDesk Context

DealDesk Context runs 100% serverless inside Atlassian Forge (`Runs on Atlassian` architecture) with **zero external data egress**.

- **Data Accessed**: Jira issue metadata (deal titles, descriptions, labels, links, comments) and Confluence pages/titles matched via user-scoped Atlassian REST APIs.
- **Data Stored**: Only compact governance sign-off records (issue key, sign-off department, timestamp, approver display name) in Atlassian-hosted Forge Key-Value Storage (`@forge/kvs`).
- **Third-Party Sharing**: None. No customer deal terms, contract values, or PII ever leave your Atlassian Cloud tenant.
- **Retention & Removal**: Uninstalling DealDesk Context removes app access immediately and deletes tenant KVS data per Atlassian Forge retention policies.
