/**
 * Migration 311: a sample building or storm report belongs to the company that added it (sample_company_id). A reader of building_index or storm_report
 * (both installation-wide) shows a company the real rows and its own sample rows only. `(select app_company_id())` is evaluated once per statement.
 * `alias` is the table's name or alias in the query.
 */
export const sampleVisible = (alias: string): string => `(${alias}.sample_company_id is null or ${alias}.sample_company_id = (select app_company_id()))`;
