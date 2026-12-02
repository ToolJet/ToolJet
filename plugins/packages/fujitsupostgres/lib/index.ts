import PostgresqlQueryService from '@tooljet-plugins/postgresql';

// Fujitsu Enterprise Postgres speaks the PostgreSQL wire protocol and SQL dialect, so it reuses the
// PostgreSQL connector as-is: connection (manual, connection string, SSL, SSH tunnel), SQL mode,
// GUI mode and the schema/table/column lookups. Only the manifest differs (name, kind, port 27500).
export default class Fujitsupostgres extends PostgresqlQueryService {}
