// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract TimeLockedVault {
    struct Deposit {
        uint256 amount;
        uint256 unlockTime;
    }

    mapping(address => Deposit[]) private _deposits;
    mapping(address => uint256) private _depositCounts;

    event Deposited(address indexed user, uint256 amount, uint256 unlockTime);
    event Withdrawn(address indexed user, uint256 amount);

    function deposit(uint256 unlockTime) external payable {
        require(unlockTime > block.timestamp, "Unlock time must be in the future");
        require(msg.value > 0, "Deposit amount must be greater than 0");

        _deposits[msg.sender].push(Deposit({
            amount: msg.value,
            unlockTime: unlockTime
        }));

        _depositCounts[msg.sender]++;

        emit Deposited(msg.sender, msg.value, unlockTime);
    }

    function withdraw(uint256 index) external {
        require(index < _depositCounts[msg.sender], "Invalid deposit index");
        Deposit storage deposit = _deposits[msg.sender][index];
        require(block.timestamp >= deposit.unlockTime, "Deposit is still locked");
        require(deposit.amount > 0, "Deposit amount is zero");

        uint256 amount = deposit.amount;
        deposit.amount = 0; // Prevents re-withdrawal

        (bool success, ) = msg.sender.call{value: amount}("");
        require(success, "Transfer failed");

        emit Withdrawn(msg.sender, amount);
    }

    function getDepositCount(address user) external view returns (uint256) {
        return _depositCounts[user];
    }

    function getDepositInfo(address user, uint256 index) external view returns (uint256 amount, uint256 unlockTime) {
        require(index < _depositCounts[user], "Invalid deposit index");
        Deposit storage deposit = _deposits[user][index];
        return (deposit.amount, deposit.unlockTime);
    }
}

