/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/doxxi.json`.
 */
export type Doxxi = {
  "address": "2CKsUNmVfyCFszNAqyZ7vydU2643Voa9EopBUbmi415E",
  "metadata": {
    "name": "doxxi",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Doxxi: verifiable income statements on Solana"
  },
  "instructions": [
    {
      "name": "initializeConfig",
      "docs": [
        "One-time setup. The signer must be the program upgrade authority and becomes `config.admin`."
      ],
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "program",
          "address": "2CKsUNmVfyCFszNAqyZ7vydU2643Voa9EopBUbmi415E"
        },
        {
          "name": "programData"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "initializeConfigArgs"
            }
          }
        }
      ]
    },
    {
      "name": "issueStatement",
      "docs": [
        "Admin sets the statement and the USDC price. The user co-signs, which accepts that price.",
        "Creates the statement and transfers that USDC to the treasury in the same instruction."
      ],
      "discriminator": [
        128,
        225,
        109,
        54,
        75,
        42,
        138,
        204
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "user",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "statement",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  109,
                  101,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "arg",
                "path": "args.statementId"
              }
            ]
          }
        },
        {
          "name": "userTokenAccount",
          "writable": true
        },
        {
          "name": "treasuryTokenAccount",
          "writable": true
        },
        {
          "name": "mint"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "issueStatementArgs"
            }
          }
        }
      ]
    },
    {
      "name": "revokeStatement",
      "docs": [
        "The user marks their statement revoked. This does not return the USDC already paid."
      ],
      "discriminator": [
        227,
        246,
        98,
        107,
        119,
        102,
        24,
        143
      ],
      "accounts": [
        {
          "name": "user",
          "signer": true,
          "relations": [
            "statement"
          ]
        },
        {
          "name": "statement",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  116,
                  101,
                  109,
                  101,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "user"
              },
              {
                "kind": "account",
                "path": "statement.statementId",
                "account": "statement"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "updateConfig",
      "docs": [
        "Admin replaces issuer, treasury, and the USDC mint. Does not change `admin` or the bump."
      ],
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "mint"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "updateConfigArgs"
            }
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "statement",
      "discriminator": [
        202,
        2,
        247,
        46,
        97,
        244,
        139,
        209
      ]
    }
  ],
  "events": [
    {
      "name": "configUpdated",
      "discriminator": [
        40,
        241,
        230,
        122,
        11,
        19,
        198,
        194
      ]
    },
    {
      "name": "statementIssued",
      "discriminator": [
        15,
        203,
        79,
        34,
        185,
        162,
        216,
        254
      ]
    },
    {
      "name": "statementRevoked",
      "discriminator": [
        64,
        68,
        72,
        226,
        249,
        63,
        75,
        156
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "invalidPeriod",
      "msg": "period_end must be after period_start"
    },
    {
      "code": 6001,
      "name": "invalidCurrency",
      "msg": "currency must be a 3-letter uppercase ISO code"
    },
    {
      "code": 6002,
      "name": "invalidCounts",
      "msg": "confirmed_count cannot exceed line_count"
    },
    {
      "code": 6003,
      "name": "invalidHash",
      "msg": "doc_hash cannot be empty"
    },
    {
      "code": 6004,
      "name": "invalidPrice",
      "msg": "price must be positive"
    },
    {
      "code": 6005,
      "name": "invalidPaymentConfig",
      "msg": "issuer, treasury, and payment mint must be set"
    },
    {
      "code": 6006,
      "name": "unauthorized",
      "msg": "unauthorized"
    },
    {
      "code": 6007,
      "name": "alreadyRevoked",
      "msg": "statement already revoked"
    },
    {
      "code": 6008,
      "name": "invalidMint",
      "msg": "invalid mint"
    },
    {
      "code": 6009,
      "name": "invalidUserAta",
      "msg": "invalid user token account"
    },
    {
      "code": 6010,
      "name": "invalidReceiverAta",
      "msg": "invalid treasury token account"
    },
    {
      "code": 6011,
      "name": "insufficientBalance",
      "msg": "insufficient balance"
    },
    {
      "code": 6012,
      "name": "wrongTreasury",
      "msg": "treasury does not match config"
    }
  ],
  "types": [
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "issuer",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "configUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "issuer",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "initializeConfigArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "issuer",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "issueStatementArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "statementId",
            "type": "u64"
          },
          {
            "name": "periodStart",
            "type": "i64"
          },
          {
            "name": "periodEnd",
            "type": "i64"
          },
          {
            "name": "currency",
            "type": "string"
          },
          {
            "name": "totalMinor",
            "type": "u64"
          },
          {
            "name": "lineCount",
            "type": "u16"
          },
          {
            "name": "confirmedCount",
            "type": "u16"
          },
          {
            "name": "docHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "statement",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "statementId",
            "type": "u64"
          },
          {
            "name": "periodStart",
            "type": "i64"
          },
          {
            "name": "periodEnd",
            "type": "i64"
          },
          {
            "name": "totalMinor",
            "type": "u64"
          },
          {
            "name": "lineCount",
            "type": "u16"
          },
          {
            "name": "confirmedCount",
            "type": "u16"
          },
          {
            "name": "docHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "paidAt",
            "type": "i64"
          },
          {
            "name": "revoked",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          },
          {
            "name": "currency",
            "docs": [
              "ISO-4217 code, e.g. \"NGN\". Variable-length, so it stays last."
            ],
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "statementIssued",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "statement",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "statementId",
            "type": "u64"
          },
          {
            "name": "docHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "totalMinor",
            "type": "u64"
          },
          {
            "name": "currency",
            "type": "string"
          },
          {
            "name": "price",
            "type": "u64"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          },
          {
            "name": "paidAt",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "statementRevoked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "statement",
            "type": "pubkey"
          },
          {
            "name": "user",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "updateConfigArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "issuer",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "paymentMint",
            "type": "pubkey"
          }
        ]
      }
    }
  ]
};
