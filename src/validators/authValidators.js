const { body } = require('express-validator');

const loginValidator = [
  body('password')
    .isString()
    .withMessage('Password is required.')
    .notEmpty()
    .withMessage('Password cannot be empty.')
];

module.exports = {
  loginValidator
};

