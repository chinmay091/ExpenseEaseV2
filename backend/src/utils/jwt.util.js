import jwt from "jsonwebtoken";
import crypto from "crypto";

// Access Token - short lived (for API authentication)
export const generateAccessToken = (payload) => {
    return jwt.sign(payload, process.env.JWT_ACCESS_SECRET, { 
        expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || "15m" 
    });
};

export const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.JWT_ACCESS_SECRET);
};

// Refresh Token - long lived (for getting new access tokens)
export const generateRefreshToken = (payload) => {
    return jwt.sign(payload, process.env.JWT_REFRESH_SECRET, { 
        expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
        // Unique id: without it, two tokens issued to one user in the same second are identical.
        jwtid: crypto.randomUUID(),
    });
};

export const verifyRefreshToken = (token) => {
    return jwt.verify(token, process.env.JWT_REFRESH_SECRET);
};

// Helper to decode token without verification (to get expiry)
export const decodeToken = (token) => {
    return jwt.decode(token);
};
