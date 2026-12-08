// Relative, not '@tooljet-plugins/postgresql': runtime images ship only plugins/dist and
// plugins/packages/common, so that package symlink dangles there and the server fails to boot.
import PostgresqlQueryService from '../../postgresql/lib';

// Fujitsu Enterprise Postgres speaks the PostgreSQL wire protocol and SQL dialect, so it reuses the
// PostgreSQL connector as-is: connection (manual, connection string, SSL, SSH tunnel), SQL mode,
// GUI mode and the schema/table/column lookups. Only the manifest differs (name, kind, port 27500).
export default class Fujitsupostgres extends PostgresqlQueryService {}
