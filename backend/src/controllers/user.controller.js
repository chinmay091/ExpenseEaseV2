import {
    getCurrentUser,
    deleteCurrentUser,
    setInitialBalance,
} from "../services/user.service.js";

export const getCurrentUserController = async (req, res) => {
    try {
        const user = await getCurrentUser(req.user.id);

        return res.status(200).json({
            success: true,
            data: user,
        });
    } catch (error) {
        console.error(error);

        return res.status(404).json({
            success: false,
            message: "User not found",
        });
    }
};

export const deleteCurrentUserController = async (req, res) => {
    try {
        await deleteCurrentUser(req.user.id);

        return res.status(200).json({
            success: true,
            message: "User deleted successfully",
        });
    } catch (error) {
        console.error(error);

        return res.status(404).json({
            success: false,
            message: "User not found",
        });
    }
};

export const setInitialBalanceController = async (req, res) => {
    try {
        const { balance } = req.body;

        if (balance === undefined || balance === null) {
            return res.status(400).json({
                success: false,
                message: "Balance is required",
            });
        }

        const numericBalance = parseFloat(balance);
        if (isNaN(numericBalance) || numericBalance < 0) {
            return res.status(400).json({
                success: false,
                message: "Balance must be a valid non-negative number",
            });
        }

        const user = await setInitialBalance(req.user.id, numericBalance);

        return res.status(200).json({
            success: true,
            message: "Initial balance set successfully",
            data: user,
        });
    } catch (error) {
        console.error(error);

        return res.status(500).json({
            success: false,
            message: "Failed to set initial balance",
        });
    }
};