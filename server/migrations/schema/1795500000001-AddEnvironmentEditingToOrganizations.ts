import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddEnvironmentEditingToOrganizations1795500000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'organizations',
      new TableColumn({
        name: 'environment_editing_enabled',
        type: 'boolean',
        isNullable: false,
        default: true,
      })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('organizations', 'environment_editing_enabled');
  }
}
