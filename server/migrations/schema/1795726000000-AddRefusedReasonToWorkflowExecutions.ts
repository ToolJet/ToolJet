import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddRefusedReasonToWorkflowExecutions1795726000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(
      'workflow_executions',
      new TableColumn({ name: 'refused_reason', type: 'varchar', isNullable: true })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumn('workflow_executions', 'refused_reason');
  }
}
