'use strict';

// @databricks/sql pulls in thrift, whose ESM dependency this Jest version cannot transform.
jest.mock('@databricks/sql', () => ({ DBSQLClient: class {} }));

const Databricks = require('../lib').default;

describe('databricks', () => {
  describe('_buildDatabricksMergeQuery', () => {
    it('should escape a backtick in the table, primary key and column identifiers', () => {
      const service = new Databricks();

      const { query } = service['_buildDatabricksMergeQuery']('tbl`evil', ['id`evil'], [
        { column: 'id`evil', value: 1 },
        { column: 'name`evil', value: 'x' },
      ]);

      expect(query).toContain('MERGE INTO `tbl``evil` AS target');
      expect(query).toContain('? AS `id``evil`');
      expect(query).toContain('target.`id``evil` = source.`id``evil`');
      expect(query).toContain('WHEN MATCHED THEN UPDATE SET target.`name``evil` = source.`name``evil`');
    });

    it('should leave ordinary identifiers unchanged', () => {
      const service = new Databricks();

      const { query, params } = service['_buildDatabricksMergeQuery']('users', ['id'], [
        { column: 'id', value: 7 },
        { column: 'name', value: 'ada' },
      ]);

      expect(query).toBe(
        'MERGE INTO `users` AS target USING (SELECT ? AS `id`, ? AS `name`) AS source ON (target.`id` = source.`id`)' +
          ' WHEN MATCHED THEN UPDATE SET target.`name` = source.`name`' +
          ' WHEN NOT MATCHED THEN INSERT (`id`, `name`) VALUES (source.`id`, source.`name`)'
      );
      expect(params).toEqual([7, 'ada']);
    });
  });

  describe('_fetchTables pagination', () => {
    it('should refuse a non-numeric limit before opening a connection', async () => {
      const service = new Databricks();
      service.getConnection = jest.fn();

      await expect(service['_fetchTables']({}, '', 1, '10; DROP TABLE users')).rejects.toMatchObject({
        name: 'QueryError',
        message: 'Invalid pagination',
        description: 'limit must be a non-negative integer',
      });
      expect(service.getConnection).not.toHaveBeenCalled();
    });

    it('should refuse a negative page', async () => {
      const service = new Databricks();
      service.getConnection = jest.fn();

      await expect(service['_fetchTables']({}, '', -2, 10)).rejects.toMatchObject({
        name: 'QueryError',
        description: 'page must be a non-negative integer',
      });
      expect(service.getConnection).not.toHaveBeenCalled();
    });
  });
});
