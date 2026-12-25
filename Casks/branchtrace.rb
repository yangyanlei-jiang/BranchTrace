cask "branchtrace" do
  version "0.2.3"
  sha256 "5a4b1b1845acb6afee6b9343fc016184336904e469aeff207b5720eeb974ee38"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
