import { Injectable, NotImplementedException } from '@nestjs/common';

/** App tests run only where Code mode is available (EE and Cloud). */
@Injectable()
export class AppTestsService {
  run(): Promise<never> {
    throw new NotImplementedException();
  }

  latest(): Promise<never> {
    throw new NotImplementedException();
  }
}
