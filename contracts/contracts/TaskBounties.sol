// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title TaskBounties
/// @notice Post a small task with an ETH reward. Someone submits their work, and the poster approves it (reward paid)
///         or rejects it (the task reopens). The poster can cancel an open task at any time and gets the reward back.
///         Submissions close at the task's deadline (stretch feature: deadlines and refunds).
/// @dev Every state change emits an event: the backend learns everything from events, never from storage reads.
contract TaskBounties {
    enum Status {
        Open, // waiting for a submission
        Submitted, // one submission is waiting for the poster's review
        Completed, // approved, reward paid to the worker
        Cancelled // cancelled by the poster, reward refunded
    }

    struct Task {
        address poster;
        uint64 deadline; // unix seconds; no submissions after this
        Status status;
        uint256 reward; // wei, held by this contract until approve/cancel
        address worker; // current (or final) submitter
        string title;
    }

    uint256 public constant MAX_TITLE = 100;
    uint256 public constant MAX_DESCRIPTION = 500;
    uint256 public constant MAX_PROOF = 300;

    uint256 public taskCount;
    mapping(uint256 => Task) private _tasks;

    event TaskPosted(uint256 indexed taskId, address indexed poster, string title, string description, uint256 reward, uint64 deadline);
    event WorkSubmitted(uint256 indexed taskId, address indexed worker, string proof);
    event WorkRejected(uint256 indexed taskId, address indexed worker);
    event TaskCompleted(uint256 indexed taskId, address indexed worker, uint256 reward);
    event TaskCancelled(uint256 indexed taskId, address indexed poster, uint256 refund);

    error InvalidTitle();
    error InvalidDescription();
    error InvalidProof();
    error ZeroReward();
    error InvalidDeadline();
    error TaskNotFound(uint256 taskId);
    error NotPoster(uint256 taskId);
    error WrongStatus(uint256 taskId, Status status);
    error DeadlinePassed(uint256 taskId);
    error PosterCannotSubmit(uint256 taskId);
    error TransferFailed();

    modifier exists(uint256 taskId) {
        if (taskId == 0 || taskId > taskCount) revert TaskNotFound(taskId);
        _;
    }

    modifier onlyPoster(uint256 taskId) {
        if (_tasks[taskId].poster != msg.sender) revert NotPoster(taskId);
        _;
    }

    /// @notice Post a task. The ETH sent with this call is the reward, locked here until approve or cancel.
    function postTask(string calldata title, string calldata description, uint64 deadline) external payable returns (uint256 taskId) {
        if (bytes(title).length == 0 || bytes(title).length > MAX_TITLE) revert InvalidTitle();
        if (bytes(description).length > MAX_DESCRIPTION) revert InvalidDescription();
        if (msg.value == 0) revert ZeroReward();
        if (deadline <= block.timestamp) revert InvalidDeadline();

        taskId = ++taskCount;
        _tasks[taskId] = Task({ poster: msg.sender, deadline: deadline, status: Status.Open, reward: msg.value, worker: address(0), title: title });
        emit TaskPosted(taskId, msg.sender, title, description, msg.value, deadline);
    }

    /// @notice Submit your work (a link or short note) for an open task, before its deadline.
    function submitWork(uint256 taskId, string calldata proof) external exists(taskId) {
        Task storage t = _tasks[taskId];
        if (t.status != Status.Open) revert WrongStatus(taskId, t.status);
        if (block.timestamp > t.deadline) revert DeadlinePassed(taskId);
        if (msg.sender == t.poster) revert PosterCannotSubmit(taskId);
        if (bytes(proof).length == 0 || bytes(proof).length > MAX_PROOF) revert InvalidProof();

        t.status = Status.Submitted;
        t.worker = msg.sender;
        emit WorkSubmitted(taskId, msg.sender, proof);
    }

    /// @notice Poster accepts the submission: the worker is paid the reward.
    function approveWork(uint256 taskId) external exists(taskId) onlyPoster(taskId) {
        Task storage t = _tasks[taskId];
        if (t.status != Status.Submitted) revert WrongStatus(taskId, t.status);

        // Checks -> Effects -> Interactions: state is final before any ETH leaves the contract.
        uint256 amount = t.reward;
        address worker = t.worker;
        t.status = Status.Completed;
        t.reward = 0;
        emit TaskCompleted(taskId, worker, amount);

        (bool ok, ) = worker.call{ value: amount }("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Poster rejects the submission: the task is open again for someone else.
    function rejectWork(uint256 taskId) external exists(taskId) onlyPoster(taskId) {
        Task storage t = _tasks[taskId];
        if (t.status != Status.Submitted) revert WrongStatus(taskId, t.status);

        address worker = t.worker;
        t.status = Status.Open;
        t.worker = address(0);
        emit WorkRejected(taskId, worker);
    }

    /// @notice Poster cancels an open task (e.g. nobody did it before the deadline) and gets the reward back.
    /// @dev Not allowed while a submission is waiting for review, so a worker's submitted work can't be ignored by cancelling.
    function cancelTask(uint256 taskId) external exists(taskId) onlyPoster(taskId) {
        Task storage t = _tasks[taskId];
        if (t.status != Status.Open) revert WrongStatus(taskId, t.status);

        uint256 amount = t.reward;
        t.status = Status.Cancelled;
        t.reward = 0;
        emit TaskCancelled(taskId, msg.sender, amount);

        (bool ok, ) = msg.sender.call{ value: amount }("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Read one task (handy for scripts and Etherscan; the app reads from the backend).
    function getTask(uint256 taskId) external view exists(taskId) returns (Task memory) {
        return _tasks[taskId];
    }
}
