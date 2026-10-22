import { BadRequestException, HttpStatus, NotFoundException } from "@nestjs/common";
import { ZodValidationException } from "nestjs-zod";
import { z } from "zod";
import { ErrorCode } from "@eswear/shared";
import { toApiError } from "./all-exceptions.filter";
import { AppException } from "./app.exception";

describe("toApiError", () => {
  it("passes AppException through", () => {
    const { status, body } = toApiError(
      new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "Already exists", { email: "taken" }),
    );
    expect(status).toBe(409);
    expect(body).toEqual({ code: "CONFLICT", message: "Already exists", fields: { email: "taken" } });
  });

  it("maps zod validation errors to fields", () => {
    const result = z
      .object({ pin: z.string().length(6), address: z.object({ city: z.string() }) })
      .safeParse({
        pin: "12",
        address: {},
      });
    const { status, body } = toApiError(new ZodValidationException(result.error!));
    expect(status).toBe(400);
    expect(body.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(Object.keys(body.fields ?? {}).sort()).toEqual(["address.city", "pin"]);
  });

  it("maps Nest HTTP exceptions to codes", () => {
    expect(toApiError(new NotFoundException("Nope")).body).toEqual({ code: "NOT_FOUND", message: "Nope" });
    expect(toApiError(new BadRequestException()).body.code).toBe("BAD_REQUEST");
  });

  it("hides unknown errors behind INTERNAL", () => {
    const { status, body } = toApiError(new Error("db password is hunter2"));
    expect(status).toBe(500);
    expect(body.code).toBe(ErrorCode.INTERNAL);
    expect(body.message).not.toMatch(/hunter2/);
  });
});
