import { Exclude, Expose, Type } from 'class-transformer';

@Exclude()
export class EnvironmentV2ResponseDto {
  @Expose()
  id: string;

  @Expose()
  name: string;

  @Expose()
  priority: number;
}

@Exclude()
export class ListEnvironmentsV2ResponseDto {
  @Expose()
  @Type(() => EnvironmentV2ResponseDto)
  data: EnvironmentV2ResponseDto[];
}

export const toEnvironmentV2Response = ({
  id,
  name,
  priority,
}: {
  id: string;
  name: string;
  priority: number;
}): EnvironmentV2ResponseDto => Object.assign(new EnvironmentV2ResponseDto(), { id, name, priority });

export const toListEnvironmentsV2Response = (
  environments: { id: string; name: string; priority: number }[]
): ListEnvironmentsV2ResponseDto =>
  Object.assign(new ListEnvironmentsV2ResponseDto(), { data: environments.map(toEnvironmentV2Response) });
