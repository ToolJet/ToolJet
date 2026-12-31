import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddPasswordRecoveryDeadlines1798647621000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumns('users', [
      new TableColumn({ name: 'expired_password_token_expiry', type: 'timestamptz', isNullable: true }),
      new TableColumn({ name: 'password_locked_until', type: 'timestamptz', isNullable: true }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropColumns('users', ['password_locked_until', 'expired_password_token_expiry']);
  }
}
