export function getErrorMessage(error) {
    if (error instanceof Error && error.message.trim().length > 0) {
        return error.message;
    }
    return "Unknown error";
}
export function isErrnoException(error) {
    return error instanceof Error && "code" in error;
}
