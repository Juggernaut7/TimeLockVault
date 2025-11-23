import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.connect();

// Helper functions for time manipulation
async function getLatestBlockTime(): Promise<number> {
  const block = await ethers.provider.getBlock("latest");
  return block!.timestamp;
}

async function increaseTime(seconds: number): Promise<void> {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine", []);
}

async function setTime(timestamp: number): Promise<void> {
  await network.provider.send("evm_setNextBlockTimestamp", [timestamp]);
  await network.provider.send("evm_mine", []);
}

describe("TimeLockedVault", function () {
  let vault: any;
  let owner: any;
  let user1: any;
  let user2: any;

  beforeEach(async function () {
    [owner, user1, user2] = await ethers.getSigners();
    vault = await ethers.deployContract("TimeLockedVault");
  });

  describe("Deposit", function () {
    it("Should allow users to deposit ETH with a future unlock time", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const futureTime = (await getLatestBlockTime()) + 3600; // 1 hour from now

      await expect(
        vault.connect(user1).deposit(futureTime, { value: depositAmount })
      )
        .to.emit(vault, "Deposited")
        .withArgs(user1.address, depositAmount, futureTime);

      expect(await vault.getDepositCount(user1.address)).to.equal(1n);
      
      const [amount, unlockTime] = await vault.getDepositInfo(user1.address, 0);
      expect(amount).to.equal(depositAmount);
      expect(unlockTime).to.equal(futureTime);
    });

    it("Should allow multiple deposits from the same user", async function () {
      const depositAmount1 = ethers.parseEther("1.0");
      const depositAmount2 = ethers.parseEther("2.0");
      const futureTime1 = (await getLatestBlockTime()) + 3600;
      const futureTime2 = (await getLatestBlockTime()) + 7200;

      await vault.connect(user1).deposit(futureTime1, { value: depositAmount1 });
      await vault.connect(user1).deposit(futureTime2, { value: depositAmount2 });

      expect(await vault.getDepositCount(user1.address)).to.equal(2n);

      const [amount1, unlockTime1] = await vault.getDepositInfo(user1.address, 0);
      const [amount2, unlockTime2] = await vault.getDepositInfo(user1.address, 1);

      expect(amount1).to.equal(depositAmount1);
      expect(unlockTime1).to.equal(futureTime1);
      expect(amount2).to.equal(depositAmount2);
      expect(unlockTime2).to.equal(futureTime2);
    });

    it("Should reject deposit with unlock time in the past", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const pastTime = (await getLatestBlockTime()) - 3600;

      await expect(
        vault.connect(user1).deposit(pastTime, { value: depositAmount })
      ).to.be.revertedWith("Unlock time must be in the future");
    });

    it("Should reject deposit with zero amount", async function () {
      const futureTime = (await getLatestBlockTime()) + 3600;

      await expect(
        vault.connect(user1).deposit(futureTime, { value: 0 })
      ).to.be.revertedWith("Deposit amount must be greater than 0");
    });

    it("Should track deposits separately for different users", async function () {
      const depositAmount1 = ethers.parseEther("1.0");
      const depositAmount2 = ethers.parseEther("2.0");
      const futureTime = (await getLatestBlockTime()) + 3600;

      await vault.connect(user1).deposit(futureTime, { value: depositAmount1 });
      await vault.connect(user2).deposit(futureTime, { value: depositAmount2 });

      expect(await vault.getDepositCount(user1.address)).to.equal(1n);
      expect(await vault.getDepositCount(user2.address)).to.equal(1n);

      const [amount1] = await vault.getDepositInfo(user1.address, 0);
      const [amount2] = await vault.getDepositInfo(user2.address, 0);

      expect(amount1).to.equal(depositAmount1);
      expect(amount2).to.equal(depositAmount2);
    });
  });

  describe("Withdraw", function () {
    it("Should allow withdrawal after unlock time", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const lockDuration = 3600; // 1 hour
      const unlockTime = (await getLatestBlockTime()) + lockDuration;

      await vault.connect(user1).deposit(unlockTime, { value: depositAmount });

      // Fast forward time past unlock time
      await increaseTime(lockDuration + 1);

      const initialBalance = await ethers.provider.getBalance(user1.address);

      const tx = await vault.connect(user1).withdraw(0);
      const receipt = await tx.wait();
      const gasUsed = receipt!.gasUsed * receipt!.gasPrice;

      const finalBalance = await ethers.provider.getBalance(user1.address);

      expect(finalBalance).to.equal(initialBalance + depositAmount - gasUsed);

      await expect(tx)
        .to.emit(vault, "Withdrawn")
        .withArgs(user1.address, depositAmount);
    });

    it("Should prevent withdrawal before unlock time", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const lockDuration = 3600;
      const unlockTime = (await getLatestBlockTime()) + lockDuration;

      await vault.connect(user1).deposit(unlockTime, { value: depositAmount });

      // Try to withdraw before unlock time
      await expect(
        vault.connect(user1).withdraw(0)
      ).to.be.revertedWith("Deposit is still locked");
    });

    it("Should prevent withdrawal of already withdrawn deposit", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const lockDuration = 3600;
      const unlockTime = (await getLatestBlockTime()) + lockDuration;

      await vault.connect(user1).deposit(unlockTime, { value: depositAmount });

      await increaseTime(lockDuration + 1);

      // First withdrawal should succeed
      await vault.connect(user1).withdraw(0);

      // Second withdrawal should fail
      await expect(
        vault.connect(user1).withdraw(0)
      ).to.be.revertedWith("Deposit amount is zero");
    });

    it("Should allow withdrawal of specific deposit index", async function () {
      const depositAmount1 = ethers.parseEther("1.0");
      const depositAmount2 = ethers.parseEther("2.0");
      const lockDuration1 = 3600;
      const lockDuration2 = 7200;
      const unlockTime1 = (await getLatestBlockTime()) + lockDuration1;
      const unlockTime2 = (await getLatestBlockTime()) + lockDuration2;

      await vault.connect(user1).deposit(unlockTime1, { value: depositAmount1 });
      await vault.connect(user1).deposit(unlockTime2, { value: depositAmount2 });

      // Fast forward to unlock first deposit
      await increaseTime(lockDuration1 + 1);

      // Withdraw first deposit
      await expect(vault.connect(user1).withdraw(0))
        .to.emit(vault, "Withdrawn")
        .withArgs(user1.address, depositAmount1);

      // Second deposit should still be locked
      await expect(
        vault.connect(user1).withdraw(1)
      ).to.be.revertedWith("Deposit is still locked");

      // Fast forward to unlock second deposit
      await increaseTime(lockDuration2 - lockDuration1);

      // Withdraw second deposit
      await expect(vault.connect(user1).withdraw(1))
        .to.emit(vault, "Withdrawn")
        .withArgs(user1.address, depositAmount2);
    });

    it("Should reject withdrawal with invalid index", async function () {
      await expect(
        vault.connect(user1).withdraw(0)
      ).to.be.revertedWith("Invalid deposit index");
    });

    it("Should prevent other users from withdrawing someone else's deposit", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const lockDuration = 3600;
      const unlockTime = (await getLatestBlockTime()) + lockDuration;

      await vault.connect(user1).deposit(unlockTime, { value: depositAmount });

      await increaseTime(lockDuration + 1);

      // user2 tries to withdraw user1's deposit
      await expect(
        vault.connect(user2).withdraw(0)
      ).to.be.revertedWith("Invalid deposit index");
    });
  });

  describe("View Functions", function () {
    it("Should return correct deposit count", async function () {
      expect(await vault.getDepositCount(user1.address)).to.equal(0n);

      const futureTime = (await getLatestBlockTime()) + 3600;
      await vault.connect(user1).deposit(futureTime, { value: ethers.parseEther("1.0") });
      expect(await vault.getDepositCount(user1.address)).to.equal(1n);

      await vault.connect(user1).deposit(futureTime, { value: ethers.parseEther("1.0") });
      expect(await vault.getDepositCount(user1.address)).to.equal(2n);
    });

    it("Should return correct deposit info", async function () {
      const depositAmount = ethers.parseEther("1.5");
      const futureTime = (await getLatestBlockTime()) + 3600;

      await vault.connect(user1).deposit(futureTime, { value: depositAmount });

      const [amount, unlockTime] = await vault.getDepositInfo(user1.address, 0);
      expect(amount).to.equal(depositAmount);
      expect(unlockTime).to.equal(futureTime);
    });

    it("Should reject getDepositInfo with invalid index", async function () {
      await expect(
        vault.getDepositInfo(user1.address, 0)
      ).to.be.revertedWith("Invalid deposit index");
    });
  });

  describe("Edge Cases", function () {
    it("Should handle withdrawal exactly at unlock time", async function () {
      const depositAmount = ethers.parseEther("1.0");
      const lockDuration = 3600;
      const unlockTime = (await getLatestBlockTime()) + lockDuration;

      await vault.connect(user1).deposit(unlockTime, { value: depositAmount });

      // Fast forward to exactly unlock time
      await setTime(unlockTime);

      await expect(vault.connect(user1).withdraw(0))
        .to.emit(vault, "Withdrawn")
        .withArgs(user1.address, depositAmount);
    });

    it("Should handle multiple users with multiple deposits", async function () {
      const futureTime1 = (await getLatestBlockTime()) + 3600;
      const futureTime2 = (await getLatestBlockTime()) + 7200;

      await vault.connect(user1).deposit(futureTime1, { value: ethers.parseEther("1.0") });
      await vault.connect(user1).deposit(futureTime2, { value: ethers.parseEther("2.0") });
      await vault.connect(user2).deposit(futureTime1, { value: ethers.parseEther("3.0") });
      await vault.connect(user2).deposit(futureTime2, { value: ethers.parseEther("4.0") });

      expect(await vault.getDepositCount(user1.address)).to.equal(2n);
      expect(await vault.getDepositCount(user2.address)).to.equal(2n);

      await increaseTime(3601);

      // user1 and user2 can both withdraw their first deposits
      await expect(vault.connect(user1).withdraw(0))
        .to.emit(vault, "Withdrawn")
        .withArgs(user1.address, ethers.parseEther("1.0"));

      await expect(vault.connect(user2).withdraw(0))
        .to.emit(vault, "Withdrawn")
        .withArgs(user2.address, ethers.parseEther("3.0"));
    });
  });
});

