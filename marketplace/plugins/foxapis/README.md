# FoxAPIs

Verified, sourced answers from FoxAPIs, every claim cited: private raises (SEC Form D), layoff notices, executive changes, company search and US federal contract awards. Each row carries its source link.

Get a key at https://foxapis.com/trial?ref=tooljet. Pricing: https://foxapis.com/pricing?ref=tooljet. Docs: https://foxapis.com/docs?ref=tooljet.

Operations: List private raises, List layoff notices, Executive changes, Search companies, Contract awards.

The list operations return `rows`, `has_more` and `next_cursor`. To fetch only new rows, store `next_cursor` from the last run that returned rows and pass it in the `After cursor` field of the next run. A run that finds nothing returns no rows and is not charged.
