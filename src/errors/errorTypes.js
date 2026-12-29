/**
 * Extends class to manage errors in the different services
 *
 * * ConflictError      - Return error message and status 409
 * * CredentialError    - Return error message and status 401
 * * NotFoundError      - Return error message and status 404
 * * ForbiddenError      - Return error message and status 403
 * * BadRequestError    - Return error message and status 400
 */
class ConflictError extends Error {
    constructor(message = 'Conflict') {
        super(message);
        this.status = 409;
    }
}

class CredentialError extends Error {
    constructor(message = 'Credential'){
        super(message);
        this.status = 401
    }
}

class NotFoundError extends Error {
    constructor(message = 'NotFound'){
        super(message);
        this.status = 404
    }
}

class ForbiddenError extends Error {
    constructor(message = 'Forbidden'){
        super(message);
        this.status = 403
    }
}

class BadRequestError extends Error {
    constructor(message = 'Bad request'){
        super(message);
        this.status = 400
    }
}

// * `code` lets the client tell apart the reasons a reset link is rejected
class ResetTokenError extends Error {
    constructor(code){
        super(
            code === 'TOKEN_ALREADY_USED'
                ? 'This password reset link has already been used. Please request a new password reset.'
                : 'This password reset link is invalid or has expired. Please request a new password reset.'
        );
        this.status = 400;
        this.code = code;
    }
}

// * 400 and not 401: the session is valid, only the password sent is wrong
class InvalidCurrentPasswordError extends BadRequestError {
    constructor(){
        super('The current password is not correct');
        this.code = 'INVALID_CURRENT_PASSWORD';
    }
}
module.exports = { BadRequestError, InvalidCurrentPasswordError, ResetTokenError, ConflictError, CredentialError, NotFoundError, ForbiddenError };
