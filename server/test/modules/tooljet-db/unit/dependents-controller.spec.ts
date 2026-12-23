import { ClassSerializerInterceptor } from '@nestjs/common';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { TooljetDbController } from '@modules/tooljet-db/controller';

/** @group database */
describe('TooljetDbController serialization', () => {
  it('should serialize responses at controller level', () => {
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, TooljetDbController)).toContain(ClassSerializerInterceptor);
  });
});
