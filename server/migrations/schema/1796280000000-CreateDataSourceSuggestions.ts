import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateDataSourceSuggestions1796280000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'data_source_suggestions',
        columns: [
          { name: 'id', type: 'uuid', isGenerated: true, default: 'gen_random_uuid()', isPrimary: true },
          { name: 'suggestion_text', type: 'varchar', length: '500', isNullable: false },
          { name: 'email', type: 'varchar', length: '255', isNullable: false },
          { name: 'instance_id', type: 'uuid', isNullable: true },
          { name: 'organization_id', type: 'uuid', isNullable: true },
          { name: 'created_at', type: 'timestamp', default: 'now()', isNullable: false },
        ],
      }),
      true
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('data_source_suggestions', true);
  }
}
