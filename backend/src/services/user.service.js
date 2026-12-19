import User from "../models/user.model.js";

export const getCurrentUser = async (userId) => {
  const user = await User.findByPk(userId, {
    attributes: ["id", "name", "email", "initialBalance", "balanceSetAt", "createdAt"],
  });

  if (!user) {
    throw new Error("USER_NOT_FOUND");
  }

  return user;
}

export const deleteCurrentUser = async (userId) => {
  const user = await User.findByPk(userId);

  if (!user) {
    throw new Error("USER_NOT_FOUND");
  }

  await user.destroy();
};

export const setInitialBalance = async (userId, balance) => {
  const user = await User.findByPk(userId);

  if (!user) {
    throw new Error("USER_NOT_FOUND");
  }

  user.initialBalance = balance;
  user.balanceSetAt = new Date();
  await user.save();

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    initialBalance: Number(user.initialBalance),
    balanceSetAt: user.balanceSetAt,
    createdAt: user.createdAt,
  };
};
